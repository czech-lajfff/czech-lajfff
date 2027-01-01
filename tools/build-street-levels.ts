// Skutečná výška ulic na nábřežích: mřížka terénu po 10 m rozmaže svah a zeď do vozovky, ta pak visí napříč i o desítky
// procent. Uzly pod ulicí se proto proloží výškou z DMR 5G v ose a na krajích vozovky a kolejí tak, aby napříč ležela rovně.
// npx vite-node tools/build-street-levels.ts [--osm=data-raw/osm.json] [--terrain=public/data/terrain.bin] → src/data/streetLevels.json
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { TerrainData } from '../src/data/types';
import { decodeBase, decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../src/data/worldCodec.mjs';
import { pointInRing } from '../src/core/util';
import { surfaceHeight } from '../src/world/heightfield';
import { between, quayProfile } from '../src/world/promenades';
import { PALACKEHO_FRAME } from '../src/world/palackehoLayout';
import { fitStartTerrain, fittedNodes } from '../src/world/startTerrain';
import { inStrip, streetStrips } from '../src/roads/bankWall';
import { RoadIndex } from '../src/roads/workerRoads';
import { streetRows as rows, vysehradWays } from '../src/world/vysehradStreet';
import { cutMask, packCut } from '../src/world/streetCut';
import { levelStreetGround, packLevels, unpackLevels, STREET_LEVELS, type StreetNode } from '../src/world/streetLevels';
import { readRoads } from './lib/road-files.mjs';
import { streetCover, streetSlits } from './lib/street-cover';
import { inBox, spliceLevels, spliceWalls } from './lib/splice-levels';
import { addToCut, cityWalkNodes, walkPatches } from './lib/walk-cut';
import { dmr5gBBox, loadDmr5g, wgsToKrovak } from './fetch-dem.mjs';
import { toLatLon } from './lib/proj.mjs';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** ulice, které se srovnají: celé nábřeží Edvarda Beneše a okolí konce Palackého mostu, za nimi výška plynule přejde na dnešní zem */
const STREETS = /^(nábřeží Edvarda Beneše|nábřeží Kapitána Jaroše|Rašínovo nábřeží|Janáčkovo nábřeží|Palackého náměstí)$/, WHOLE = /^nábřeží Edvarda Beneše$/;
/** do jaké vzdálenosti platí skutečná výška a na kolika metrech pak přejde na zem [od nábřeží, od mostu] */
const FULL = [14, 50], FADE = [110, 110];
const WALK = /footway|path|steps|cycleway|pedestrian|crossing|track|service_minor/;
/** krok vzorků, okolí ulice, ve kterém se počítá i se sousedními cestami, chodník vedle vozovky, spodní cesta pod ulicí, sousední ulice a rozdíl výšky, od kterého jsou to dvě úrovně (m) */
const STEP = 4, AROUND = 24, WALKWAY = 2, BELOW = 2, BESIDE = 16, LEDGE = 1.2;
/** chodník ulice je od okraje vozovky nejvýš takhle daleko (m); cesty na břehu pod zdí začínají skoro 4 m od ní */
const PAVEMENT = 2.5;
/** délka slepého vjezdu do svahu (m) */
const BLIND = 30;
/** do první hloubky pod zemí ulice zůstane na zemi, od druhé platí spočtená výška (m) */
const SAME = [0.15, 0.4];
/** souvislé místo, kde by ulice ležela všude nejvýš takhle hluboko pod zemí, zůstane na zemi celé (m) */
const SHALLOW = 0.5;
/** Roh chodníku na Klárově: pěšiny ho tu kříží přes 70cm hranu, zářez by rozřezal rovnou dlažbu na šikmé kusy. Ulice tu leží na
 * zemi jako dřív [x, z, poloměr, za kolik metrů dál platí spočtená výška]; obecné řešení patří k ostatním nábřežím (#1408). */
const FLAT = [[-735, -528, 17, 12]];
/** poslední metry vjezdu už leží na zemi, ne v zářezu */
const DRIVE_TOP = 3;
/** vozovka je nejvýš takhle daleko za korunou zdi (m), aby koruna byla ve výšce ulice */
const KERB = 8;
const T = 500, DIR = 'public/data/world/';

const source = 'src/data/streetLevels.json';
const path = arg('out', source);
const only = arg('vyrez', ''), vysehradOnly = process.argv.includes('--vysehrad');
const terrainFile = readFileSync(arg('terrain', 'public/data/terrain.bin'));
const terrainHash = createHash('sha256').update(terrainFile).digest('hex');
const previous = only || vysehradOnly ? JSON.parse(readFileSync(source, 'utf8')) : undefined;
if (previous && previous.terrain !== terrainHash) throw Error('Změna terénu vyžaduje úplný výpočet');
const terrain = decodeTerrain(unpackTerrainSync(terrainFile)) as TerrainData;
// Pod skálou měří DMR skálu, nikoli vozovku. Přímý spád mezi dvěma
// měřenými body mimo ústí, na obou koncích jedna buňka přechodu na původní terén.
function tunnelLevels(t: TerrainData) {
  const tile = decodeTile(readFileSync(DIR + tileFile(-1,5)));
  const ways = [...tile.roads,...tile.rails].filter(r=>r.tunnel && vysehradWays.has(r.id));
  if (ways.length!==vysehradWays.size) throw Error('Změněné cesty Vyšehradského tunelu');
  const start = surfaceHeight(t,-380,2640), end = surfaceHeight(t,-360,2710);
  const nodes:StreetNode[]=[], mask:number[]=[];
  for (let z=2630;z<=2710;z++) {
    const j=Math.max(1,rows.findIndex(r=>r[0]>=z)), a=rows[j-1], b=rows[j];
    const at=(k:number)=>a[k]+(b[k]-a[k])*(z-a[0])/(b[0]-a[0]);
    for (let x=Math.round(at(1));x<=Math.round(at(2));x++) mask.push(x,z);
  }
  for (let z=2640;z<=2700;z+=t.cell) for (let x=-390;x<=-350;x+=t.cell) {
    const i=(z-t.z0)/t.cell*t.nx+(x-t.x0)/t.cell;
    if (t.heights[i]<5 || !mask.some((u,k)=>k%2===0 && Math.abs(u-x)<t.cell && Math.abs(mask[k+1]-z)<t.cell)) continue;
    const y=Math.round(100*(start+(end-start)*(z-2640)/70))/100;
    nodes.push({i,y,ground:y,raise:true});
  }
  // Přesnou hranici určí stejné pásy vozovky a kolejí jako ve workeru.
  const upper=packLevels(nodes), index=new RoadIndex(readRoads()), local={...t}, saved={...STREET_LEVELS};
  const cover=()=>{
    Object.assign(STREET_LEVELS,{upper:unpackLevels(upper),cut:cutMask(mask),patches:[]});
    levelStreetGround(local);
    return streetCover(local,index);
  };
  const {pokes}=cover();
  for (const {x,z} of pokes) if (z>2630 && z<2710 && x>-390 && x<-350) mask.push(Math.round(x),Math.round(z));
  const {holes,under}=cover();
  const patches=[...holes,...under.filter(p=>p.over>0.02).map(p=>({...p,kind:2}))].flatMap(({x,z,kind})=>{
    const corners=[-0.25,0.25].flatMap(a=>[-0.25,0.25].map(b=>surfaceHeight(local.cut!.grid,x+a,z+b)));
    return [Math.floor(x*2),Math.floor(z*2),Math.ceil(Math.max(...corners)*100),kind];
  });
  Object.assign(STREET_LEVELS,saved);
  return {start,end,upper,cut:packCut(cutMask(mask)),patches};
}
const vysehrad=tunnelLevels(terrain);
if (vysehradOnly) {
  writeFileSync(path,JSON.stringify({...previous,vysehrad})+'\n');
  process.exit(0);
}
// zem za nábřežní zdí a místa s vlastním profilem upraví svět už při načtení (startTerrain.ts), počítá se proto se stejnou zemí
const base = decodeBase(unpackWorldSync(readFileSync(`${DIR}base.bin`)));
const fixed = fittedNodes(terrain);
// severní předpolí Hlávkova mostu: ulici za mostem změřilo DMR, úprava terénu je tu jen pro svah pod mostem
for (const i of fixed) { const x = terrain.x0 + (i % terrain.nx) * terrain.cell, z = terrain.z0 + Math.floor(i / terrain.nx) * terrain.cell; if (x > 1090 && x < 1170 && z < -1155 && z > -1200) fixed.delete(i); }
const quays = fitStartTerrain(terrain, base, []);
const dem = await loadDmr5g(dmr5gBBox(300), 5, { offline: true });
function measured(x: number, z: number): number {
  const [lat, lon] = toLatLon(x, z), [e, n] = wgsToKrovak(lat, lon), { w, data: d, res } = dem;
  const fx = (e - dem.xmin) / res - 0.5, fy = (dem.ymax - n) / res - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), a = fx - ix, b = fy - iy, i = iy * w + ix;
  return (d[i] * (1 - a) + d[i + 1] * a) * (1 - b) + (d[i + w] * (1 - a) + d[i + w + 1] * a) * b - terrain.waterLevelAsl;
}

/** DMR je bez mostovek, u konce Palackého mostu proto spadne z ulice k řece: tam platí výška ulice pár metrů před mostem [od, do, měřeno v, půlšířka] */
const HEADS = [[-9, 3, -9.5, 14], [251, 259, 259.5, 8]];
/** konce mostů s vozovkou nebo tramvají, které navazují na ulici: bod a směr od mostu */
const heads: { x: number; z: number; ux: number; uz: number }[] = [];
const headAt = (s: number, o: number) => HEADS.find(([a, b, , half]) => s > a && s < b && Math.abs(o) < half);
function real(x: number, z: number): number {
  const s = PALACKEHO_FRAME.station(x, z), o = PALACKEHO_FRAME.offset(x, z), head = headAt(s, o);
  const p = head && PALACKEHO_FRAME.at(head[2], Math.max(-11, Math.min(11, o)));
  if (p) return measured(p.x, p.z);
  // stejně u ostatních mostů: kde DMR u konce mostovky padá k řece, platí ulice o pár metrů dál
  let y = measured(x, z);
  for (const { x: ex, z: ez, ux, uz } of heads) {
    const along = (x - ex) * ux + (z - ez) * uz;
    if (along < -6 || along > 9 || Math.abs((z - ez) * ux - (x - ex) * uz) > 10) continue;
    const back = Math.max(...[4, 8, 12].map((d) => measured(x + ux * d, z + uz * d)));
    if (back - y > 0.5) y = back;
  }
  return y;
}

interface Way { id: number; tram: boolean; p: number[]; w: number; walk: boolean; steps: boolean; street: boolean; tx: number; tz: number }
/** `y`: výška chodníku podle ulice, u které leží */
interface Sample { x: number; z: number; px: number; pz: number; half: number; way: Way; y?: number; /** podíl skutečné výšky, zbytek je dnešní zem */ k: number }
const osm = JSON.parse(readFileSync(arg('osm', 'data-raw/osm.json'), 'utf8')), names = new Set<number>(), whole = new Set<number>();
for (const e of osm.elements ?? osm) if (e.type === 'way' && e.tags?.highway && STREETS.test(e.tags.name ?? '')) { names.add(e.id); if (WHOLE.test(e.tags.name)) whole.add(e.id); }
const ways: Way[] = [];
for (const [tx, tz] of JSON.parse(readFileSync(`${DIR}index.json`, 'utf8')).list as [number, number][]) {
  if (!existsSync(DIR + tileFile(tx, tz))) continue;
  const { roads, rails } = decodeTile(readFileSync(DIR + tileFile(tx, tz)));
  for (const r of roads) if (!r.bridge && !r.tunnel) { const walk = WALK.test(r.t); ways.push({ id: r.id, tram: false, p: r.p, w: r.w, walk, steps: r.t === 'steps', street: names.has(r.id) && !walk, tx, tz }); }
  for (const r of rails) if (r.t === 'tram' && !r.bridge && !r.tunnel) ways.push({ id: r.id, tram: true, p: r.p, w: 2.9, walk: false, steps: false, street: false, tx, tz });
}
/** cesta na zemi, která začíná nebo vede v konci mostu */
const meets = (x: number, z: number) => ways.filter((w) => { for (let i = 0; i < w.p.length; i += 2) if (Math.hypot(w.p[i] - x, w.p[i + 1] - z) < 0.3) return true; return false; });
/** konce mostů [cesta, bod, směr od mostu], u kterých ulice pokračuje po zemi */
const bridgeEnds = [...base.bridges, ...base.bridgeRails].flatMap((b: { id: number; t: string; p: ArrayLike<number> }) => [false, true].flatMap((last) => {
  const n = b.p.length, [i, j] = last ? [n - 2, n - 4] : [0, 2], x = b.p[i], z = b.p[i + 1], l = Math.hypot(x - b.p[j], z - b.p[j + 1]) || 1, on = meets(x, z);
  return on.length ? [{ b, x, z, ux: (x - b.p[j]) / l, uz: (z - b.p[j + 1]) / l, on }] : [];
}));
for (const { b, x, z, ux, uz } of bridgeEnds) if (!WALK.test(b.t) && Math.hypot(x, z) < 4500 && Math.abs(PALACKEHO_FRAME.offset(x, z)) > 40) heads.push({ x, z, ux, uz });

const quay: { x: number; z: number }[] = [], fade = (d: number, n: number) => { const t = Math.max(0, Math.min(1, 1 - (d - FULL[n]) / FADE[n])); return t * t * (3 - 2 * t); };
/** Rašínovo nábřeží pod Palackého mostem (#1408): plný DMR v z = 1625 až 1780; severní přechod 25 m, jižní 80 m je dočasný, další úsek ho posune */
const RASIN = { x0: -600, x1: -440, from: 1625, to: 1780, north: 25, south: 80 };
const rasinShare = (x: number, z: number): number => {
  if (x < RASIN.x0 || x > RASIN.x1) return 0;
  const t = Math.max(0, Math.min(1, 1 - (z < RASIN.from ? (RASIN.from - z) / RASIN.north : (z - RASIN.to) / RASIN.south)));
  return t * t * (3 - 2 * t);
};
const bridge = [PALACKEHO_FRAME.at(0), PALACKEHO_FRAME.at(PALACKEHO_FRAME.length)], shares = new Map<string, number>();
/** kolik ze skutečné výšky ulice v bodě platí */
const shareOf = (x: number, z: number): number => Math.max(rasinShare(x, z), bridgeShare(x, z));
const bridgeShare = (x: number, z: number): number => {
  if (Math.min(...bridge.map((p) => Math.hypot(p.x - x, p.z - z))) > FULL[1] + FADE[1] && (x < -980 || x > 560 || z < -1040 || z > -270)) return 0;
  const key = `${x.toFixed(2)},${z.toFixed(2)}`; let k = shares.get(key);
  if (k === undefined) { let d = Infinity; for (const q of quay) d = Math.min(d, Math.hypot(q.x - x, q.z - z)); k = Math.max(fade(d, 0), ...bridge.map((p) => fade(Math.hypot(p.x - x, p.z - z), 1))); shares.set(key, k); }
  return k;
};
function* along(way: Way): Generator<Sample> {
  const { p, w, tx, tz } = way;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz) || 1;
    for (let s = 0; s < l; s += STEP) {
      const x = p[i] + dx * s / l, z = p[i + 1] + dz * s / l;
      // cesta je celá v každé dlaždici, kterou vede; počítá se jednou
      if (Math.floor(x / T) === tx && Math.floor(z / T) === tz) yield { x, z, px: -dz / l, pz: dx / l, half: w / 2, way, k: shareOf(x, z) };
    }
  }
}
for (const w of ways) if (whole.has(w.id) && w.street) quay.push(...along(w));
shares.clear();
const street = ways.filter((w) => w.street).flatMap((w) => [...along(w)]).filter((s) => s.k > 0), cells = new Map<string, Sample[]>();
for (const s of street) { const k = `${Math.floor(s.x / AROUND)},${Math.floor(s.z / AROUND)}`; if (cells.has(k)) cells.get(k)!.push(s); else cells.set(k, [s]); }
const nearest = (x: number, z: number): Sample | null => {
  let best: Sample | null = null, d = AROUND;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of cells.get(`${Math.floor(x / AROUND) + a},${Math.floor(z / AROUND) + b}`) ?? []) { const q = Math.hypot(s.x - x, s.z - z); if (q < d) { d = q; best = s; } }
  return best;
};
let samples = [...street]; const low = new Set<number>(), beside = new Map<number, number[]>();
// nejdřív vozovky a koleje: chodník se řídí vozovkou, u které leží, i když patří jiné ulici
const roadway: Sample[] = [...street];
const curb = (x: number, z: number): Sample | null => {
  let best: Sample | null = null, d = AROUND;
  for (const s of roadway) { const q = Math.hypot(s.x - x, s.z - z) - s.half; if (q < d) { d = q; best = s; } }
  return best;
};
/** krátká cesta, která končí ve svahu nad ulicí a na nic nenavazuje */
const drives = new Set<number>();
const blind = (w: Way): boolean => {
  const n = w.p.length, [a, b] = [[w.p[0], w.p[1]], [w.p[n - 2], w.p[n - 1]]];
  if (w.tram || w.walk || Math.hypot(a[0] - b[0], a[1] - b[1]) > BLIND || ![a, b].some(([x, z]) => nearest(x, z))) return false;
  const free = [a, b].filter(([x, z]) => meets(x, z).length === 1);
  if (free.length !== 1) return false;
  const q = nearest(free[0][0], free[0][1]), up = q ? surfaceHeight(terrain, free[0][0], free[0][1]) - real(q.x, q.z) : 0;
  if (up > 1) console.log(`slepý vjezd ${w.id}, konec ${up.toFixed(1)} m nad ulicí, DMR ${(real(free[0][0], free[0][1]) - real(q!.x, q!.z)).toFixed(1)} m`);
  return up > 1;
};
for (const w of [...ways.filter((w) => !w.walk), ...ways.filter((w) => w.walk)]) if (!w.street) {
  const near = [...along(w)].flatMap((s) => { const q = nearest(s.x, s.z); return q ? [{ s, under: real(q.x, q.z) - real(s.x, s.z) > BELOW }] : []; });
  // chodník ulice na koruně zdi: DMR ho s patou zdi rozmaže, patří ale k ulici a leží v její výšce
  const gaps = near.map(({ s }) => { const q = nearest(s.x, s.z)!; return Math.hypot(q.x - s.x, q.z - s.z) - q.half; }).sort((a, b) => a - b);
  if (w.walk && !w.steps && gaps.length && gaps[gaps.length >> 1] < PAVEMENT) {
    beside.set(w.id, [...beside.get(w.id) ?? [], ...near.map(({ s }) => curb(s.x, s.z)!.way.id)]);
    for (const { s } of near) { const q = curb(s.x, s.z)!; samples.push({ ...s, y: real(q.x, q.z) }); }
    continue;
  }
  // náplavka a cesty pod zdí si nechají výšku břehu, cesty ve stráni nad ulicí ulici nezvednou
  if (!w.tram && near.filter((n) => n.under).length * 2 > near.length) { low.add(w.id); continue; }
  // slepý vjezd do svahu: ulici nezapustí, stoupá z ní zářezem na dnešní zem (`dig`)
  if (blind(w)) { low.add(w.id); drives.add(w.id); continue; }
  const level = near.filter(({ s }) => { const q = nearest(s.x, s.z)!; return !w.walk || Math.abs(real(s.x, s.z) - real(q.x, q.z)) < 1; });
  // stezka ve stráni nad ulicí leží na svahu, ne na ulici
  if (level.length * 2 < near.length) low.add(w.id); else for (const { s } of level) { samples.push(s); if (!w.walk && !w.tram) roadway.push(s); }
}

samples = samples.filter((s) => s.k > 0);

// nejmenší čtverce: neznámé jsou výšky uzlů mřížky, kterých se ulice dotýká
const { x0, z0, cell, nx, heights } = terrain;
function weights(x: number, z: number): [number, number][] {
  const fx = (x - x0) / cell, fz = (z - z0) / cell, ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, a = iz * nx + ix;
  return v > u ? [[a, 1 - v], [a + nx + 1, u], [a + nx, v - u]] : [[a, 1 - u], [a + 1, u - v], [a + nx + 1, v]];
}
type Row = { i: number[]; w: number[]; y: number };
const at = (i: number) => [x0 + (i % nx) * cell, z0 + Math.floor(i / nx) * cell] as const;
/** nejmenší čtverce sdruženými gradienty; `node` = index uzlu mřížky pro každou neznámou */
function least(rows: readonly Row[], node: readonly number[]): Map<number, number> {
  const N = node.length;
  const times = (v: Float64Array): Float64Array => { const o = new Float64Array(N); for (const r of rows) { let s = 0; for (let k = 0; k < r.i.length; k++) s += r.w[k] * v[r.i[k]]; for (let k = 0; k < r.i.length; k++) o[r.i[k]] += r.w[k] * s; } return o; };
  const y = Float64Array.from(node, (i) => heights[i]), r = times(y).map((v) => -v);
  for (const q of rows) for (let k = 0; k < q.i.length; k++) r[q.i[k]] += q.w[k] * q.y;
  const dot = (a: Float64Array, b: Float64Array) => { let s = 0; for (let i = 0; i < N; i++) s += a[i] * b[i]; return s; };
  const p = r.slice();
  for (let rr = dot(r, r), n = 0; rr > 1e-8 && n < 4000; n++) {
    const q = times(p), a = rr / dot(p, q);
    for (let i = 0; i < N; i++) { y[i] += a * p[i]; r[i] -= a * q[i]; }
    const next = dot(r, r);
    for (let i = 0; i < N; i++) p[i] = r[i] + next / rr * p[i];
    rr = next;
  }
  return new Map(node.map((i, k) => [i, y[k]]));
}
/** výška uzlů, na které leží dané řezy napříč rovně a v ose podle DMR */
function solve(list: readonly Sample[]): Map<number, number> {
  const rows: Row[] = [], index = new Map<number, number>();
  const put = (parts: [number, number][], y: number, weight: number) => rows.push({ i: parts.map(([n]) => { if (!index.has(n)) index.set(n, index.size); return index.get(n)!; }), w: parts.map(([, k]) => k * weight), y: y * weight });
  const minus = (a: [number, number][], b: [number, number][]): [number, number][] => [...a, ...b.map(([n, k]) => [n, -k] as [number, number])];
  for (const { x, z, px, pz, half, way, y, k: share } of list) {
    const h = half + (way.walk || way.tram ? 0 : WALKWAY), L = weights(x - px * h, z - pz * h), R = weights(x + px * h, z + pz * h), C = weights(x, z), k = way.walk ? 0.3 : 1;
    const flat = (q: [number, number][]) => q.reduce((v, [i, w]) => v + heights[i] * w, 0), rest = 1 - share;
    put(C, share * (y ?? real(x, z)) + rest * flat(C), k); put(minus(L, R), rest * (flat(L) - flat(R)), 3 * k); put(minus(L, C), rest * (flat(L) - flat(C)), 2 * k);
  }
  const node = [...index.keys()];
  // uzel, kterého se ulice dotkne jen okrajem, pokračuje v rovině sousedů; na konci úpravy má sklon dnešní země, jinak by tam ulice stoupla a hned spadla
  for (const i of node) for (const d of [1, nx, nx + 1]) if (index.has(i + d)) put([[i, 1], [i + d, -1]], (1 - shareOf(...at(i))) * (heights[i] - heights[i + d]), d === nx + 1 ? 0.7 : 1);
  // ústí tunelu, předpolí mostu a kolejiště mají svou výšku: ulice na ni navazuje
  for (const i of node) if (fixed.has(i)) put([[i, 1]], heights[i], 20);
  return least(rows, node);
}

// dvě ulice vedle sebe v různé výšce, mezi nimi zeď: spodní dostane vlastní vrstvu uzlů. Kde se výšky shodují (připojení),
// počítá se cesta v obou, takže na sebe navazují.
const cars = samples.filter((s) => !s.way.walk), pool = new Map<string, Sample[]>(), bucket = (x: number, z: number) => `${Math.floor(x / BESIDE)},${Math.floor(z / BESIDE)}`;
for (const s of cars) { const k = bucket(s.x, s.z); if (pool.has(k)) pool.get(k)!.push(s); else pool.set(k, [s]); }
const around = (s: Sample, test: (q: Sample) => boolean) => {
  let best: Sample | null = null, d = BESIDE;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of pool.get(bucket(s.x + a * BESIDE, s.z + b * BESIDE)) ?? []) { const l = Math.hypot(q.x - s.x, q.z - s.z); if (l < d && test(q)) { d = l; best = q; } }
  return best;
};
const share = new Map<number, [number, number]>();
for (const s of cars) {
  const y = real(s.x, s.z), n = share.get(s.way.id) ?? [0, 0];
  n[1]++; if (around(s, (q) => q.way.id !== s.way.id && real(q.x, q.z) - y > LEDGE)) n[0]++;
  share.set(s.way.id, n);
}
const under = new Set([...share].filter(([, [a, n]]) => a > n * 0.3).map(([id]) => id));
// kratší úsek téže spodní silnice, vedle kterého je horní ulice o kus dál (pod Hlávkovým mostem), patří do spodní vrstvy také
for (let more = true; more;) {
  more = false;
  for (const w of ways) {
    if (!w.street || under.has(w.id)) continue;
    const mine = cars.filter((s) => s.way.id === w.id), joined = ways.some((u) => under.has(u.id) && [0, u.p.length - 2].some((i) => [0, w.p.length - 2].some((j) => Math.hypot(u.p[i] - w.p[j], u.p[i + 1] - w.p[j + 1]) < 0.3)));
    if (!joined || !mine.length || mine.filter((s) => cars.some((q) => !under.has(q.way.id) && q.way.id !== w.id && Math.hypot(q.x - s.x, q.z - s.z) < 32 && real(q.x, q.z) - real(s.x, s.z) > 4)).length * 2 < mine.length) continue;
    under.add(w.id); more = true;
  }
}
// chodník má vrstvu vozovky, u které leží
for (const [id, streets] of beside) if (streets.filter((s) => under.has(s)).length * 2 > streets.length) under.add(id);
const layer = (mine: (w: Way) => boolean) => samples.filter((s) => {
  if (!s.way.walk && mine(s.way)) return true;
  const own = around(s, (q) => mine(q.way));
  const y = s.y ?? real(s.x, s.z);
  // co leží hluboko pod touhle vrstvou, by ji stáhlo dolů, i když je poblíž i její nízký konec
  if (mine === main && cars.some((q) => mine(q.way) && Math.hypot(q.x - s.x, q.z - s.z) < 32 && real(q.x, q.z) - y > 4)) return false;
  return own ? Math.abs(real(own.x, own.z) - y) < 0.7 : !s.way.walk && mine === main;
});
const main = (w: Way) => !under.has(w.id), lists = [layer(main), layer((w) => under.has(w.id))], solved = lists.map(solve);
// kde by ulice ležela jen o kousek níž než země, leží na ní jako dřív: jinak by se kvůli pár centimetrům vyřízl terén a okraj zakrývaly desky
let kept = 0;
for (const nodes of solved) for (const [i, v] of nodes) {
  const d = heights[i] - v, t = Math.max(0, Math.min(1, (d - SAME[0]) / (SAME[1] - SAME[0])));
  if (d > 0 && t < 1) { nodes.set(i, heights[i] - d * t * t * (3 - 2 * t)); kept++; }
}
const near8 = [1, -1, nx, -nx, nx + 1, -nx - 1, nx - 1, 1 - nx];
for (const nodes of solved) {
  const deep = new Map([...nodes].filter(([i, v]) => heights[i] - v > 0.005).map(([i, v]) => [i, heights[i] - v]));
  for (const first of [...deep.keys()]) if (deep.has(first)) {
    const part = [first]; let most = deep.get(first)!; deep.delete(first);
    for (const i of part) for (const d of near8) { const v = deep.get(i + d); if (v !== undefined) { most = Math.max(most, v); part.push(i + d); deep.delete(i + d); } }
    if (most < SHALLOW) for (const i of part) { nodes.set(i, heights[i]); kept++; console.log(`mělké místo ${at(i).join(';')}`); }
  }
  for (const [i, v] of nodes) for (const [x, z, r, fade] of FLAT) {
    const [a, b] = at(i), t = Math.max(0, Math.min(1, (Math.hypot(a - x, b - z) - r) / fade));
    if (t < 1) { nodes.set(i, heights[i] + (v - heights[i]) * t * t * (3 - 2 * t)); kept++; }
  }
}
console.log(`na zemi nebo těsně pod ní zůstalo ${kept} uzlů`);
const levels = solved.map((nodes) => { const g = { ...terrain, heights: Float32Array.from(heights) }; for (const [i, v] of nodes) g.heights[i] = v; return g; });
// stezka, která se žádné ulice nedotýká a jen protíná buňku s jejím uzlem, leží dál na svahu: uzel ulice by ji zařízl pod zem
{
  const clear = (w: Way) => [...along(w)].every((s) => { const q = curb(s.x, s.z); return !q || Math.hypot(q.x - s.x, q.z - s.z) - q.half > PAVEMENT; });
  for (const w of ways) if (w.walk && !low.has(w.id) && !beside.has(w.id) && clear(w) && [...along(w)].some((s) => [-1, 0, 1].some((u) => { const x = s.x + s.px * s.half * u, z = s.z + s.pz * s.half * u; return surfaceHeight(terrain, x, z) - surfaceHeight(levels[0], x, z) > 0.3; }))) { low.add(w.id); console.log(`stezka ${w.id} zůstane na svahu`); }
}
const ground = { ...terrain, heights: Float32Array.from(heights) };
// Mřížka země se nemění. Kde by nad ulici vyčnívala, terén se pod vozovkou a chodníkem nekreslí (streetCut.ts) a platí tam
// výška, která ulici nikde neprorazí: uzly pod ulicí se kvůli ní sníží (Hildrethova metoda), vedle ulice to není vidět.
const banks = ways.filter((w) => low.has(w.id)).flatMap((w) => [...along(w)]);
const levelOf = (way: Way) => levels[under.has(way.id) ? 1 : 0];
const mineOf = (k: number) => lists[k].filter((s) => s.way.walk || levelOf(s.way) === levels[k]);
const bounds: { i: number[]; w: number[]; most: number; push: number }[] = [];
levels.forEach((level, n) => {
  for (const { x, z, px, pz, half, way } of mineOf(n)) {
    const h = half + (way.walk || way.tram ? 0.3 : WALKWAY);
    for (const u of [-1, -0.5, 0, 0.5, 1]) for (const s of [0, STEP / 2]) {
      const parts = weights(x + px * h * u + pz * s, z + pz * h * u - px * s).filter(([, w]) => w > 0.001), y = parts.reduce((v, [i, w]) => v + level.heights[i] * w, 0) + (Math.abs(u) === 1 ? 0.05 : 0.01);
      const fix = parts.filter(([i]) => fixed.has(i)), free = parts.filter(([i]) => !fixed.has(i));
      if (free.length) bounds.push({ i: free.map(([i]) => i), w: free.map(([, w]) => w), most: y - fix.reduce((v, [i, w]) => v + heights[i] * w, 0), push: 0 });
    }
  }
});
for (let round = 0; round < 400; round++) for (const b of bounds) {
  let over = -b.most, size = 0;
  for (let k = 0; k < b.i.length; k++) { over += b.w[k] * ground.heights[b.i[k]]; size += b.w[k] * b.w[k]; }
  const t = Math.max(over / size, -b.push);
  if (t) { b.push += t; for (let k = 0; k < b.i.length; k++) ground.heights[b.i[k]] -= t * b.w[k]; }
}

const roadIndex = new RoadIndex(readRoads('public/data/roads.bin')), CUT_EDGE = 0.6, CUT_FROM = 0.01, TRACK_ROOM = 1.8;
const nodesOf = (): StreetNode[][] => solved.map((m) => [...m].map(([i, v]): StreetNode => ({ i, y: v, ground: ground.heights[i], raise: false })).sort((a, b) => a.i - b.i));
/** uzly masky po metru, kde by země vyčnívala nad ulici: od kraje pásu o kousek dál (tam ji zakryje koruna zídky) */
const digEnds: { x: number; z: number; /** směr dolů po cestě */ ux: number; uz: number; h: (x: number, z: number) => number }[] = [];
/** uzly pod pásem ulice a schodů a těsně vedle nich: z masky nesmí zmizet, jinak by před zídkou zůstal kus země */
const core = new Set<string>();
function cutNodes(own: ReadonlySet<number>, dig?: ReadonlyMap<number, (x: number, z: number) => number>): number[] {
  const at = new Set<string>(), steps = new Set<string>();
  // uzly ulice mění výšku i cestám sousední dlaždice
  for (const [tx, tz] of [...new Set(samples.flatMap((s) => [-40, 0, 40].flatMap((a) => [-40, 0, 40].map((b) => `${Math.floor((s.x + a) / T)},${Math.floor((s.z + b) / T)}`))))].map((k) => k.split(',').map(Number))) {
    if (!existsSync(DIR + tileFile(tx, tz))) continue;
    const { roads, rails } = decodeTile(readFileSync(DIR + tileFile(tx, tz)));
    const tracks = new Set(rails.map((r) => r.id));
    const level = (id: number) => dig?.get(id) ?? (low.has(id) ? undefined : (x: number, z: number) => surfaceHeight(levels[under.has(id) ? 1 : 0], x, z));
    for (const s of streetStrips({ roads, rails, way: (id) => roadIndex.way(id), street: level }, (id) => own.has(id), (id) => !!dig?.has(id))) for (let k = 0; k + 3 < s.p.length; k += 2) {
      const r = Math.max(s.left, s.right) + 1, part = { ...s, p: Array.from(s.p).slice(k, k + 4) }, [ax, az, bx, bz] = part.p;
      for (let x = Math.floor(Math.min(ax, bx) - r); x <= Math.max(ax, bx) + r; x++) for (let z = Math.floor(Math.min(az, bz) - r); z <= Math.max(az, bz) + r; z++) if (inStrip(part, x, z, CUT_EDGE) && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => surfaceHeight(terrain, x + a, z + b) > s.h(x + a, z + b) + CUT_FROM)) { (s.dig ? steps : at).add(`${x},${z}`); const u = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2); const beside = Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / Math.hypot(bx - ax, bz - az);
        // v průjezdu tramvaje nesmí zem vyčnívat ani o pár centimetrů
        if (u >= 0 && u <= 1 && surfaceHeight(terrain, x, z) > s.h(x, z) + (tracks.has(s.id) && beside < TRACK_ROOM ? 0.03 : 0.3)) core.add(`${x},${z}`); }
    }
  }
  // u horního konce zářezu navazuje cesta, která leží na zemi; přes stupně ale zem vyčnívat nesmí ani tam, kde je svah vedle nich vyšší
  for (const { x, z, ux, uz, h } of digEnds) for (const k of steps) { const [a, b] = k.split(',').map(Number); if (Math.hypot(a - x, b - z) < 2.6 && ((a - x) * ux + (b - z) * uz < -0.5 || surfaceHeight(terrain, a, b) < h(a, b) + 0.1)) steps.delete(k); }
  return [...new Set([...at, ...steps])].map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]).flat();
}
/** země, jak ji uvidí hra */
const gameGround = (own: ReadonlySet<number>) => { const t: TerrainData = { ...terrain, cut: undefined }, n = nodesOf(); levelStreetGround(t, { upper: n[0], lower: n[1], under, low, cut: cutMask(cutNodes(own)) }); return t; };
let field = gameGround(new Set());

// Cesty, které na srovnanou ulici nepatří celé: cesta mezi ulicí a náplavkou dostane výšku podél osy (`paths`), v uzlech stejnou jako cesty, na které navazuje.
interface Line { id: number; way: Way; p: number[]; s: number[]; y: number[]; /** podíl dnešní země: 0 = výška z osy, 1 = cesta leží na zemi jako dřív */ k: number[] }
const CLOSE = 1, KNOT = 4, SMOOTH_PATH = 12, SETTLE = [6, 14], spot = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;
const touched = new Set(solved.flatMap((m) => [...m.keys()])), nearNodes = (w: Way) => { for (const { x, z } of along(w)) if (weights(x, z).some(([i]) => touched.has(i))) return true; return false; };
const affected = ways.filter(nearNodes), known = new Set(affected.map((w) => w.id)), partOf = new Map(ways.filter((w) => known.has(w.id)).map((w) => [w.p, w.id])), sampled = new Set(samples.map((s) => s.way.id)), own = new Map<number, Line[]>();
/** díly téže cesty z různých dlaždic spojené v jednu čáru */
const chains = (id: number): number[][] => {
  const out: number[][] = [];
  for (const { p } of ways) if (partOf.get(p) === id) {
    let line = [...p];
    for (let k = 0; k < out.length; k++) {
      const q = out[k], same = (i: number, j: number) => Math.hypot(q[i] - line[j], q[i + 1] - line[j + 1]) < 0.15;
      if (same(q.length - 2, 0)) line = [...q, ...line.slice(2)]; else if (same(0, line.length - 2)) line = [...line, ...q.slice(2)]; else continue;
      out.splice(k, 1); k = -1;
    }
    out.push(line);
  }
  return out;
};
const lineHeight = (lines: readonly Line[], x: number, z: number): number => {
  let best = Infinity, y = 0;
  for (const l of lines) for (let k = 0; k + 3 < l.p.length; k += 2) {
    const dx = l.p[k + 2] - l.p[k], dz = l.p[k + 3] - l.p[k + 1], u = Math.max(0, Math.min(1, ((x - l.p[k]) * dx + (z - l.p[k + 1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(l.p[k] + dx * u - x, l.p[k + 1] + dz * u - z);
    if (d < best) { best = d; const y0 = l.y[k / 2] + (l.y[k / 2 + 1] - l.y[k / 2]) * u, part = l.k[k / 2] + (l.k[k / 2 + 1] - l.k[k / 2]) * u; y = y0 + (surfaceHeight(field, x, z) - y0) * part; }
  }
  return y;
};
/** skutečná výška cesty: pod koncem mostu platí DMR, když mu odpovídá i dnešní zem (náplavka) */
const truth = (x: number, z: number) => { const y = measured(x, z); return Math.abs(y - surfaceHeight(terrain, x, z)) < CLOSE ? y : real(x, z); };
/** výška, kterou cesta dostane ve hře (streetLevels.ts) */
const inGame = (n: number) => { const g = { ...terrain, heights: Float32Array.from(heights) }; for (const [i, v] of solved[n]) g.heights[i] = v; return g; };
const nodesAt = new Map<string, Way[]>(), ends = new Set(bridgeEnds.map((e) => spot(e.x, e.z)));
for (const w of ways) if (Math.hypot(w.p[0], w.p[1]) < 6000) for (let i = 0; i < w.p.length; i += 2) { const k = spot(w.p[i], w.p[i + 1]), l = nodesAt.get(k); if (l) l.push(w); else nodesAt.set(k, [w]); }
for (let round = 0; round < 12; round++) {
  const grids = [inGame(0), inGame(1)];
  const plain = (w: Way, x: number, z: number) => surfaceHeight(low.has(w.id) ? field : grids[under.has(w.id) ? 1 : 0], x, z);
  const before = own.size;
  const take = new Set<number>();
  // o kolik je cesta dál od DMR než před srovnáním
  for (const w of affected) if (!w.tram && (!w.street || under.has(w.id)) && !own.has(w.id)) for (const { x, z } of along(w)) { const d = truth(x, z); if (Math.abs(plain(w, x, z) - d) - Math.abs(surfaceHeight(terrain, x, z) - d) > (w.walk ? CLOSE / 2 : CLOSE)) { take.add(w.id); break; } }
  /** společná výška v uzlu: hlavní ulice a koleje, ostatní vozovky, chodníky ulice, cesty na zemi */
  const rank = (w: Way) => own.has(w.id) || take.has(w.id) ? 9 : w.street || w.tram ? under.has(w.id) ? 0.5 : 0 : !w.walk ? 1 : low.has(w.id) ? 3 : 2;
  const nodeHeight = (k: string, x: number, z: number): number => {
    const list = nodesAt.get(k)!, r = Math.min(...list.map(rank)), first = r === 9 ? [] : list.filter((w) => rank(w) === r);
    return first.length ? first.reduce((v, w) => v + plain(w, x, z), 0) / first.length : aim(list[0], x, z);
  };
  // mimo uzly leží stezka na dnešní zemi, výšku ulice jen dorovná; spodní vozovka a chodník u ní mají skutečnou
  const aim = (w: Way, x: number, z: number) => { const low = surfaceHeight(field, x, z); if (!under.has(w.id)) return low; const d = truth(x, z); return Math.max(low, [plain(w, x, z), surfaceHeight(terrain, x, z)].find((y) => Math.abs(y - d) < CLOSE) ?? d); };
  for (const [k, list] of nodesAt) if (list.length > 1) for (const w of list) if (!w.tram && (!w.street || under.has(w.id)) && !w.steps && known.has(w.id) && !own.has(w.id) && !take.has(w.id)) { const [x, z] = k.split(',').map(Number); if (Math.abs(plain(w, x, z) - nodeHeight(k, x, z)) > (w.walk ? 0.1 : 0.25)) take.add(w.id); }
  // vyrovnání podél osy: v uzlech přesně, jinde podle DMR a hladce
  for (const id of new Set([...own.keys(), ...take])) {
    const way = affected.find((w) => w.id === id)!;
    own.set(id, chains(id).map((p): Line => {
      const q: number[] = [], fixedAt: boolean[] = [];
      for (let i = 0; i < p.length; i += 2) {
        if (i) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], n = Math.ceil(Math.hypot(dx, dz) / KNOT); for (let j = 1; j < n; j++) { q.push(p[i - 2] + dx * j / n, p[i - 1] + dz * j / n); fixedAt.push(false); } }
        q.push(p[i], p[i + 1]); fixedAt.push(new Set((nodesAt.get(spot(p[i], p[i + 1])) ?? []).map((w) => w.id)).size > 1 || ends.has(spot(p[i], p[i + 1])));
      }
      const s = [0]; for (let i = 2; i < q.length; i += 2) s.push(s[s.length - 1] + Math.max(0.1, Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1])));
      const goal = s.map((_, i) => fixedAt[i] ? nodeHeight(spot(q[2 * i], q[2 * i + 1]), q[2 * i], q[2 * i + 1]) : aim(way, q[2 * i], q[2 * i + 1])), y = goal.slice();
      // pod zem cesta neklesne ani krajem, zem by jí prorazila
      const half = (way.w || 2) / 2 + 0.2, floor = s.map((_, i) => { const a = 2 * Math.max(0, i - 1), b = 2 * Math.min(s.length - 1, i + 1), dx = q[b] - q[a], dz = q[b + 1] - q[a + 1], l = Math.hypot(dx, dz) || 1; return Math.max(...[-1, 0, 1].map((u) => surfaceHeight(field, q[2 * i] - dz / l * half * u, q[2 * i + 1] + dx / l * half * u))); });
      // střídavě: každý bod mezi svým cílem a přímkou sousedů
      for (let n = 0, move = 1; n < 2000 && move > 1e-4; n++) {
        move = 0;
        for (let i = 0; i < y.length; i++) if (!fixedAt[i]) {
          const u = !i || i === y.length - 1 ? 0 : (s[i] - s[i - 1]) / (s[i + 1] - s[i - 1]), a = y[i ? i - 1 : 1], b = y[i === y.length - 1 ? i - 1 : i + 1], v = Math.max(floor[i], (goal[i] + SMOOTH_PATH * (a + (b - a) * u)) / (1 + SMOOTH_PATH));
          move = Math.max(move, Math.abs(v - y[i])); y[i] = v;
        }
      }
      // dál od napojení na ulici leží stezka přesně jako dřív, i příčně; spodní vozovka a chodník u ní na zem přejdou s koncem úpravy
      const bound = s.filter((_, i) => fixedAt[i] && Math.abs(goal[i] - surfaceHeight(terrain, q[2 * i], q[2 * i + 1])) > 0.05);
      const k = s.map((v, i) => { if (under.has(id)) return 1 - shareOf(q[2 * i], q[2 * i + 1]); const t = Math.max(0, Math.min(1, (Math.min(Infinity, ...bound.map((b) => Math.abs(b - v))) - SETTLE[0]) / SETTLE[1])); return t * t * (3 - 2 * t); });
      return { id, way, p: q, s, y, k };
    }));
  }
  if (process.argv.includes('--cesty')) console.log(`kolo ${round}: vlastní výška ${own.size}`);
  field = gameGround(new Set(own.keys()));
  if (own.size === before) break;
}
// koruna nábřežní zdi: kde ulice vede hned za ní, je ve výšce ulice; DMR ji s patou zdi rozmaže i o pět metrů níž
const topAt = (x: number, z: number) => weights(x, z).every(([i]) => solved[0].has(i)) ? surfaceHeight(levels[0], x, z) : undefined, walls: number[] = [], wallAt = new Map<string, [number, number]>();
for (const { a, b, width = 0, island } of [...quays.tiles.values()].flat().sort((p, q) => p.a.s - q.a.s)) if (!island) for (const t of [0.25, 0.75]) {
  const v = between(a, b, t), { front, back } = quayProfile(v, width);
  wallAt.set(`${width},${Math.round(v.s * 10) / 10}`, [v.x, v.z]);
  const at = (d: number) => [v.x + v.nx * d, v.z + v.nz * d] as const, y = topAt(...at(back)), q = nearest(...at(back));
  const far = q ? Math.hypot(q.x - at(back)[0], q.z - at(back)[1]) - q.half : Infinity;
  // cesta na břehu podél zdi: tam je koruna jen nízká obruba a ulici nese zeď za ní; schody a sjezdy korunu jen kříží
  const path = banks.find((s) => !s.way.steps && Math.abs(s.px * v.nx + s.pz * v.nz) > 0.8 * Math.hypot(v.nx, v.nz) && [front, (front + back) / 2, back].some((d) => Math.hypot(s.x - at(d)[0], s.z - at(d)[1]) < 3));
  if (far < 15 && process.argv.includes('--zdi') && (y === undefined || far > KERB || path)) console.log('bez zvednutí', width, at(back).map((n) => n.toFixed(0)).join(';'), 'ulice', y === undefined ? '-' : (y + terrain.waterLevelAsl).toFixed(2), far.toFixed(1), path?.way.id ?? '');
  if (y === undefined || far > KERB || path) continue;
  walls.push(width, Math.round(v.s * 10) / 10, Math.round(y * 100) / 100);
}
const head = (s: number) => { const p = PALACKEHO_FRAME.at(s); return Math.round(surfaceHeight(levels[0], p.x, p.z) * 100) / 100; };
const decks = { palackeho: [head(-7), head(PALACKEHO_FRAME.length + 2)] };
// výška ulice v koncích mostů: mostovka na ni navazuje (Terrain.bankAt); konec na spodní cestě nebo mimo uzly ulice sem nepatří
const landings: number[] = [];
for (const { b, x, z, on } of bridgeEnds) {
  const way = on.find((w) => !w.walk && !low.has(w.id)) ?? on.find((w) => !low.has(w.id)), k = way && under.has(way.id) ? 1 : 0;
  if (!way || !weights(x, z).every(([i, w]) => w < 0.01 || solved[k].has(i))) continue;
  const y = own.has(way.id) ? lineHeight(own.get(way.id)!, x, z) : surfaceHeight(levels[k], x, z), off = y - real(x, z);
  if (process.argv.includes('--mosty')) console.log('most', b.id, b.t, x.toFixed(0), z.toFixed(0), 'ulice', (y + terrain.waterLevelAsl).toFixed(2), 'DMR', (real(x, z) + terrain.waterLevelAsl).toFixed(2), Math.abs(off) > 0.8 ? 'vynechán' : '');
  if (Math.abs(off) > 0.8 || landings.some((_, i) => i % 3 === 0 && Math.hypot(landings[i] - x, landings[i + 1] - z) < 0.3)) continue;
  landings.push(...[x, z, y].map((v) => Math.round(v * 100) / 100));
}
const nodes = nodesOf();
const pathsOf = () => [...own].sort((a, b) => a[0] - b[0]).map(([id, lines]) => [id, ...lines.map((l) => l.y.flatMap((y, i) => [l.p[2 * i], l.p[2 * i + 1], y, l.k[i]].map((v) => Math.round(v * 100) / 100)))]) as [number, ...number[][]][];
// Maska smí být jen tam, kde ji nakreslená ulice nebo koruna zídky opravdu zakryje: v díře by byla vidět podlaha zářezu.
// kousek chodníku mezi ulicí a schody je rovný, výšku překonají schody (stairsUp v roadGeometry.ts)
for (const lines of own.values()) for (const l of lines) if (l.s[l.s.length - 1] < 4) {
  const m = l.y.length - 1, steps = [0, m].map((i) => { const on = (nodesAt.get(spot(l.p[2 * i], l.p[2 * i + 1])) ?? []).filter((w) => w.id !== l.id); return on.length > 0 && on.every((w) => w.steps); });
  if (steps[0] !== steps[1]) { l.y.fill(l.y[steps[0] ? m : 0]); l.k.fill(0); }
}
// Schody a stezky, které z ulice stoupají rovnou do svahu: dnešní zem je u jejich konce výš než ulice, vedou proto zářezem se zídkami.
const dig = new Map<number, (x: number, z: number) => number>(), dug = new Map<number, number>(), DIG = 0.6, DIG_UNDER = 0.15;
for (const w of new Set(affected)) if (low.has(w.id) && !own.has(w.id) && !w.tram && !dig.has(w.id)) {
  const lines = chains(w.id); if (lines.length !== 1) continue;
  const p = lines[0], n = p.length, now = (x: number, z: number) => surfaceHeight(terrain, x, z);
  const ends = [0, n - 2].map((i) => { const [x, z] = [p[i], p[i + 1]], on = (nodesAt.get(spot(x, z)) ?? []).find((q) => q.id !== w.id && !q.steps && !low.has(q.id) && !own.has(q.id)); return on ? surfaceHeight(levels[under.has(on.id) ? 1 : 0], x, z) : undefined; });
  if (!drives.has(w.id) && !ends.some((y, i) => y !== undefined && now(p[i ? n - 2 : 0], p[i ? n - 1 : 1]) - y > DIG)) continue;
  const q: number[] = [p[0], p[1]], s = [0];
  for (let i = 2; i < n; i += 2) { const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], m = Math.ceil(Math.hypot(dx, dz) / 2), from = s[s.length - 1]; for (let j = 1; j <= m; j++) { q.push(p[i - 2] + dx * j / m, p[i - 1] + dz * j / m); s.push(from + Math.hypot(dx, dz) * j / m); } }
  const [y0, y1] = ends.map((y, i) => y ?? now(p[i ? n - 2 : 0], p[i ? n - 1 : 1]) + (drives.has(w.id) ? 0.08 : 0)), all = s[s.length - 1] || 1;
  // vjezd vychází z osy ulice, stoupat začne až za jejím krajem
  const edge = drives.has(w.id) ? [0, 1].map((i) => ends[i] === undefined ? 0 : (nearest(p[i ? n - 2 : 0], p[i ? n - 1 : 1])?.half ?? 0) + WALKWAY / 2) : [0, 0];
  // stoupá rovnoměrně, kde je země níž, leží na ní; vjezd je širší, na svahu ho drží kousek nad zemí
  const over = drives.has(w.id) ? 0.08 : 0;
  // pod vozovkou se vjezd drží těsně pod ní, i když je ulice napříč šikmá; svůj sklon má až od jejího kraje
  const road = (v: number) => { const i = Math.min(s.length - 2, Math.max(0, s.findIndex((q) => q > v) - 1)), t = (v - s[i]) / (s[i + 1] - s[i] || 1); return surfaceHeight(levels[0], q[2 * i] + (q[2 * i + 2] - q[2 * i]) * t, q[2 * i + 1] + (q[2 * i + 3] - q[2 * i + 1]) * t); };
  const foot = [0, 1].map((i) => edge[i] ? road(i ? all - edge[1] : edge[0]) : [y0, y1][i]);
  const y = s.map((v, i) => { if (edge[0] && v < edge[0]) return road(v) - 0.05; if (edge[1] && v > all - edge[1]) return road(v) - 0.05; const line = foot[0] + (foot[1] - foot[0]) * Math.max(0, Math.min(1, (v - edge[0]) / (all - edge[0] - edge[1] - (drives.has(w.id) ? DRIVE_TOP : 0)))); return i && i < s.length - 1 ? Math.min(line, Math.max(now(q[2 * i], q[2 * i + 1]) + over, Math.min(y0, y1))) : line; });
  ends.forEach((v, i) => { const [x, z] = [p[i ? n - 2 : 0], p[i ? n - 1 : 1]]; if (v === undefined || now(x, z) - v < DIG / 2) { const j = i ? n - 4 : 2, l = Math.hypot(p[j] - x, p[j + 1] - z) || 1; digEnds.push({ x, z, ux: (p[j] - x) / l, uz: (p[j + 1] - z) / l, h: (a, b) => lineHeight([line], a, b) }); } });
  const line: Line = { id: w.id, way: w, p: q, s, y, k: s.map(() => 0) };
  own.set(w.id, [line]); low.delete(w.id); dig.set(w.id, (x, z) => lineHeight([line], x, z));
  const half = (w.w || 2) / 2 + CUT_EDGE;
  for (const { x, z, px, pz } of along(w)) for (const u of [-1, -0.5, 0, 0.5, 1]) for (const [i, part] of weights(x + px * half * u, z + pz * half * u)) if (part > 0.001) dug.set(i, Math.min(dug.get(i) ?? Infinity, Math.round((lineHeight([line], x, z) - DIG_UNDER) * 100) / 100));
  console.log(`zářez ${w.id} ${all.toFixed(0)} m, z ${y0.toFixed(1)} na ${y1.toFixed(1)} m`);
}
let press = [...dug].sort((a, b) => a[0] - b[0]).flat();
/** mezera (m²), kterou uvnitř masky zakryje záplata, místo aby se kvůli ní maska zmenšila */
const SMALL_GAP = 2, /** o kolik nejvýš země vyčnívá, aby ji zakryl okraj (m) */ LEDGE_POKE = 0.35;
let mask = cutNodes(new Set(own.keys()), dig), cut = cutMask(mask), patches: number[] = [];
for (let round = 0; round < 12; round++) {
  const paths = pathsOf(), t: TerrainData = { ...terrain, cut: undefined }, levels = { upper: unpackLevels(packLevels(nodes[0])), lower: unpackLevels(packLevels(nodes[1])), under, low, joins: undefined, paths: new Map(paths.map(([id, ...l]) => [id, l])), cut, dig: new Set(dig.keys()), dug: press };
  Object.assign(STREET_LEVELS, { ...levels, patches }); levelStreetGround(t, levels);
  const { area, holes, pokes, edges, under: high, banks, triangles } = streetCover(t, roadIndex), gone = new Set<string>();
  console.log(`maska ${area.toFixed(0)} m², nezakryto ${holes.length / 4} m², země nad ulicí ${pokes.length / 4} m² (nejvýš ${Math.max(0, ...pokes.map((p) => p.over)).toFixed(2)} m), pod ulicí výš než ona ${high.length / 4} m² (nejvýš ${Math.max(0, ...high.map((p) => p.over)).toFixed(2)} m), zídek ${banks}, trojúhelníků ${triangles}`);
  // cesta s vlastní výškou může ležet níž než země spočtená pod ulicí: podlaha zářezu by ji zakryla a postava by nad ní visela
  const sink = high.filter((p) => p.over > 0.02), grid = t.cut!.grid, at = (i: number) => (Math.floor(i / t.nx) - Math.round((grid.z0 - t.z0) / t.cell)) * grid.nx + i % t.nx - Math.round((grid.x0 - t.x0) / t.cell);
  if (sink.length) {
    const most = sink.map(({ x, z, over }) => { const w = weights(x, z); return { w, y: w.reduce((v, [i, p]) => v + grid.heights[at(i)] * p, 0) - over - 0.02 }; });
    for (let n = 0; n < 60; n++) for (const { w, y } of most) { const t = (w.reduce((v, [i, p]) => v + grid.heights[at(i)] * p, 0) - y) / w.reduce((v, [, p]) => v + p * p, 0); if (t > 0) for (const [i, p] of w) if (p > 0.001) { grid.heights[at(i)] -= t * p; dug.set(i, Math.floor(grid.heights[at(i)] * 100) / 100); } }
    press = [...dug].sort((a, b) => a[0] - b[0]).flat();
  }
  // země, která o kousek vyčnívá nad dlážděný okraj a korunu, se nekreslí; kde by tím vznikla díra, uzel zase zmizí
  if (!round) {
    const more = new Set<string>(); for (let k = 0; k < mask.length; k += 2) more.add(`${mask[k]},${mask[k + 1]}`);
    const size = more.size;
    for (const { x, z, over } of [...pokes, ...edges]) if (over < LEDGE_POKE) for (const a of [0, 1]) for (const b of [0, 1]) more.add(`${Math.floor(x) + a},${Math.floor(z) + b}`);
    if (more.size > size) { mask = [...more].map((k) => k.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]).flat(); cut = cutMask(mask); continue; }
  }
  if (!holes.length) {
    if (sink.length && round < 11) continue;
    const slits = streetSlits(t, roadIndex); patches.push(...slits); console.log(`štěrbin ${slits.length / 4}`);
    break;
  }
  const on = new Set<string>(); for (let k = 0; k < mask.length; k += 2) on.add(`${mask[k]},${mask[k + 1]}`);
  // malá mezera uprostřed masky: bez uzlu by tu z ulice nebo z koleje trčel osamělý kužel svahu, zakryje ji záplata
  const cell = (x: number, z: number) => `${Math.round(x * 2 - 0.5)},${Math.round(z * 2 - 0.5)}`, open = new Set(holes.map((h) => cell(h.x, h.z))), small = new Set<string>();
  for (const first of [...open]) if (open.delete(first)) {
    const part = [first];
    for (const k of part) { const [a, b] = k.split(',').map(Number); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) { const n = `${a + i},${b + j}`; if (open.delete(n)) part.push(n); } }
    if (part.length <= SMALL_GAP * 4) for (const k of part) small.add(k);
  }
  const inside = (a: number, b: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([i, j]) => on.has(`${a + i},${b + j}`)).length > 2;
  if (!patches.length) for (const { x, z } of holes) {
    const near = [0, 1].flatMap((a) => [0, 1].map((b) => [Math.floor(x) + a, Math.floor(z) + b])).filter(([a, b]) => on.has(`${a},${b}`) && !core.has(`${a},${b}`)).sort((p, q) => Math.hypot(p[0] - x, p[1] - z) - Math.hypot(q[0] - x, q[1] - z));
    if (near.length && !(small.has(cell(x, z)) && inside(near[0][0], near[0][1]))) gone.add(near[0].join());
  }
  // co zbývá, jsou mezery u pásů ulice a schodů: země by tu stála před zídkou, zakryje je dlažba
  if (!gone.size) { patches.push(...holes.flatMap((h) => [Math.round(h.x * 2 - 0.5), Math.round(h.z * 2 - 0.5), Math.round(h.y * 100), h.kind])); console.log(`záplat ${patches.length / 4}`); if (round < 11) continue; }
  mask = mask.flatMap((_, k) => k % 2 || gone.has(`${mask[k]},${mask[k + 1]}`) ? [] : [mask[k], mask[k + 1]]); cut = cutMask(mask);
}
// dlažba mezi ulicí a souběžnou pěšinou: terén se nekreslí ani pod ní (lib/walk-cut.ts)
{
  const paths = pathsOf(), t: TerrainData = { ...terrain, cut: undefined }, now = { upper: unpackLevels(packLevels(nodes[0])), lower: unpackLevels(packLevels(nodes[1])), under, low, joins: undefined, paths: new Map(paths.map(([id, ...l]) => [id, l])), cut, dig: new Set(dig.keys()), dug: press };
  Object.assign(STREET_LEVELS, { ...now, patches }); levelStreetGround(t, now);
  const tiles = JSON.parse(readFileSync(`${DIR}index.json`, 'utf8')).list as [number, number][];
  cut = addToCut(cut, cityWalkNodes(tiles, t, roadIndex)).cut;
  patches.push(...walkPatches(terrain, { ...STREET_LEVELS, cut }, roadIndex));
}
const ids = (l: Set<number>) => [...l].sort((a, b) => a - b);
const result = { source: 'výšky DMR 5G, © ČÚZK, CC BY 4.0', terrain: terrainHash, upper: packLevels(nodes[0]), lower: packLevels(nodes[1]), under: ids(under), low: ids(low), paths: pathsOf(), dig: ids(new Set(dig.keys())), dug: press, walls, decks, landings, cut: packCut(cut), patches, vysehrad };
// `--vyrez=x0,z0,x1,z1`: do uloženého souboru se přenesou jen uzly, zídky, cesty a stezky uvnitř obdélníku, jinde zůstane bajtově stejný
if (only) {
  const [bx0, bz0, bx1, bz1] = only.split(',').map(Number), box = { x0: bx0, z0: bz0, x1: bx1, z1: bz1 };
  const old = previous as typeof result;
  const insideNode = (i: number) => { const [x, z] = at(i); return inBox(box, x, z); };
  const pointIn = (p: ArrayLike<number>) => { for (let k = 0; k < p.length; k += 2) if (inBox(box, p[k], p[k + 1])) return true; return false; };
  const here = new Set(ways.filter((w) => pointIn(w.p)).map((w) => w.id));
  const set = (a: number[], b: number[]) => [...a.filter((id) => !here.has(id)), ...b.filter((id) => here.has(id))].sort((p, q) => p - q);
  old.upper = spliceLevels(old.upper, result.upper, insideNode); old.lower = spliceLevels(old.lower, result.lower, insideNode);
  old.under = set(old.under, result.under); old.low = set(old.low, result.low); old.dig = set(old.dig, result.dig);
  old.paths = [...old.paths.filter(([id]) => !here.has(id)), ...result.paths.filter(([id]) => here.has(id))].sort((a, b) => a[0] - b[0]) as typeof old.paths;
  old.walls = spliceWalls(old.walls, result.walls, (key) => { const p = wallAt.get(key); return !!p && inBox(box, p[0], p[1]); });
  writeFileSync(path, `${JSON.stringify(old)}\n`);
  process.exit(0);
}
writeFileSync(path, `${JSON.stringify(result)}\n`);
const level = levels[0], node = [...new Set(solved.flatMap((m) => [...m.keys()]))], y = node.map((i) => solved[0].get(i) ?? solved[1].get(i)!);

const surface = (s: Sample, ulice: boolean) => (x: number, z: number) => surfaceHeight(ulice ? levelOf(s.way) : terrain, x, z);
for (const ulice of [false, true]) for (const [what, list] of [['vozovky', street], ['koleje', samples.filter((s) => s.way.tram)]] as const) {
  const q = (l: number[], f: number) => l.sort((a, b) => a - b)[Math.floor(l.length * f)].toFixed(2);
  const slope = list.map((s) => { const { x, z, px, pz, half: h } = s, H = surface(s, ulice); return Math.abs(H(x + px * h, z + pz * h) - H(x - px * h, z - pz * h)) / (2 * h) * 100; }), off = list.map((s) => Math.abs(surface(s, ulice)(s.x, s.z) - real(s.x, s.z)));
  console.log(`${ulice ? 'ulice' : 'terén'} ${what}: ${list.length} řezů, příčný sklon medián ${q(slope, 0.5)} p95 ${q(slope, 0.95)} p99 ${q(slope, 0.99)} max ${q(slope, 0.9999)} %, nad 4 % ${(slope.filter((v) => v > 4).length / slope.length * 100).toFixed(1)} %; od DMR medián ${q(off, 0.5)} p95 ${q(off, 0.95)} m`);
}
console.log('spodní ulice:', ids(under).join(', '), '| řezů', lists.map((l) => l.length).join(' + '));
const move = node.map((i) => ground.heights[i] - heights[i]), changed = move.filter((m) => Math.abs(m) > 0.02);
console.log(`${node.length} uzlů, pod ulicí země níž v ${changed.length}, o ${Math.min(...move).toFixed(1)} až ${Math.max(...move).toFixed(1)} m, spodních cest ${low.size}, bloků masky ${cut ? cut.bits.length / 64 : 0}`);
{
  // o kolik ulice stojí nad zemí na kraji chodníku: tam je vidět bok, který uzavře obrubník nebo zídka
  const gap = street.flatMap((s) => { const { x, z, px, pz, half } = s, level = levelOf(s.way); return [-1, 0, 1].map((u) => ({ u, g: surfaceHeight(level, x + px * (half + WALKWAY) * u, z + pz * (half + WALKWAY) * u) - surfaceHeight(ground, x + px * (half + WALKWAY) * u, z + pz * (half + WALKWAY) * u), x, z })); });
  for (const u of [-1, 0, 1]) { const l = gap.filter((g) => g.u === u).map((g) => g.g).sort((a, b) => a - b); console.log(`mezera ulice–země u=${u}: medián ${l[l.length >> 1].toFixed(2)} p90 ${l[Math.floor(l.length * 0.9)].toFixed(2)} p99 ${l[Math.floor(l.length * 0.99)].toFixed(2)} max ${l[l.length - 1].toFixed(2)} min ${l[0].toFixed(2)}`); }
}
