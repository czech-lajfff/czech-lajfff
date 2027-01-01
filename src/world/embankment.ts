// Kamenná nábřeží. Voda není v TileData.areas: nepřestřižený vnější obrys řeky je v base.water.
// Okna jen vybírají pobřeží v centru; směr, délka i zakřivení zdi jsou z uzlů OSM.
import { outsideStairOpening, stairOpening } from './jiraskuvStairs';
import type { QuayKit } from './ultra/quay';
import { PromenadeLife } from './promenadeLife';
import type { GameTime } from '../core/GameTime';
import { GATE_ROWS, RASIN_WIDTH, between, cutGates, gateFrames, gateLevel, pavingFrame, quayProfile, vaultWall, addPromenade, promenadeLevels, promenadeTiles, quayed, rasinLowerReach, reinforced, selected, type PavingFrame, type QuayGate, type Vertex, type Span } from './promenades';
import { smichovWallSlices } from './smichovQuayProfile';
import * as THREE from 'three';
import { tileOf, tileKey } from '../data/worldCodec.mjs';
import type { WorldStream } from './WorldStream';
import type { Collision, Seg } from './Collision';
import type { Terrain } from './Terrain';
import type { Rect } from './groundPaint';
import type { StreetLamps } from '../city/StreetLamps';
import { LampStyle } from '../city/lampLayout';
import { applyContactShade } from '../vehicles/contactShade';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import { ultraMode } from '../render/ultraMode';
import { loadLate } from '../core/loadLate';
import { inStefanikLanding } from './stefanikLanding';
import { quayField } from './quayCut';
import { PALACKEHO_FRAME } from './palackehoLayout';
import { hasLinesNear, linesNear, masarykBridgeWall, masarykSidewalk, rasinSidewalk, streetBack, streetEdge, streetLines, type StreetLines } from './quayStreet';
import { CROWN_ABOVE, liftQuayStreet, quayCrown, quayRuns, RAMP, streetWall, type Crown } from './quayCrown';
import type { AreaRec, TerrainData } from '../data/types';
import { pointInRing } from '../core/util';
import { sampleHeight } from './heightfield';

/** Stojí na břehu zeď, náplavka nebo obruba? `island` = břeh ostrova (díra v ploše řeky). */
export const walledShore = (x: number, z: number, island: boolean): boolean => island ? reinforced(x, z) : quayed(x, z, selected);
/** Díl patří právě jedné dlaždici; konce a staničení sdílejí i díly z různých dlaždic. */
export function shoreSpans(p: ArrayLike<number>, include = selected) {
  const tiles = new Map<string, Span[]>(), pts: { x: number; z: number }[] = [];
  for (let i = 0; i < p.length; i += 2) {
    if (!pts.length || p[i] !== pts.at(-1)!.x || p[i + 1] !== pts.at(-1)!.z) pts.push({ x: p[i], z: p[i + 1] });
  }
  if (pts.length && pts[0].x === pts.at(-1)!.x && pts[0].z === pts.at(-1)!.z) pts.pop();
  if (pts.length < 3) return tiles;
  const next = (i: number) => pts[(i + 1) % pts.length];
  const sign = Math.sign(pts.reduce((v, a, i) => v + a.x * next(i).z - a.z * next(i).x, 0));
  const normals = pts.map((a, i) => {
    const b = next(i), len = Math.hypot(b.x - a.x, b.z - a.z);
    return { x: sign * (b.z - a.z) / len, z: sign * (a.x - b.x) / len };
  });
  const ends = normals.map((n, i) => {
    const prev = normals[(i + pts.length - 1) % pts.length], k = Math.max(0.8, 1 + prev.x * n.x + prev.z * n.z);
    return { x: (prev.x + n.x) / k, z: (prev.z + n.z) / k };
  });
  let station = 0;
  pts.forEach((a, i) => {
    const b = next(i), n = ends[i], m = ends[(i + 1) % pts.length], len = Math.hypot(b.x - a.x, b.z - a.z);
    // spodní cesta u Masarykova nábřeží má zlomy nivelety, díly po 10 m by z nich udělaly schody ve sklonu
    const fine = (a.x + b.x) / 2 > -575 && (a.x + b.x) / 2 < -495 && (a.z + b.z) / 2 > 1170 && (a.z + b.z) / 2 < 1232;
    const steps = Math.ceil(len / (fine ? 3 : 10));
    const point = (t: number): Vertex => ({
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
      nx: n.x + (m.x - n.x) * t, nz: n.z + (m.z - n.z) * t, s: station + len * t
    });
    for (let k = 0; k < steps; k++) {
      const start = point(k / steps), end = point((k + 1) / steps), x = (start.x + end.x) / 2, z = (start.z + end.z) / 2;
      if (!include(x, z)) continue;
      const key = tileKey(...tileOf(x, z));
      if (!tiles.has(key)) tiles.set(key, []);
      tiles.get(key)!.push({ a: start, b: end });
    }
    station += len;
  });
  return tiles;
}

/** zdi, náplavky a obruby ostrovů po dlaždicích */
export const quayTiles = (river: Pick<AreaRec, 'p' | 'holes'>) => promenadeTiles(river, shoreSpans, selected);

/** Úzký kanál u lávky 485075832: řez 3 m za lícem by přes 10m buňku vyřízl suchý břeh Dětského ostrova. */
const narrowIslandCut = ({ x, z }: { x: number; z: number }) => x > -886 && x < -874 && z > 1228 && z < 1244;
/** pole pro terén ze všech zdí a obrub; břehy beze zdi (i ostrovy) ho omezují */
export function embankmentField(river: Pick<AreaRec, 'p' | 'holes'>, tiles: Map<string, Span[]>, level: (x: number, z: number) => number, bridges: Collision['bridges'], crown: Crown) {
  const walls = [...tiles.values()].flat(), ends = new Set<Span>();
  // na konci zdi zůstane svah pod korunou, jinak by pod ni bylo vidět dírou v zemi
  for (const run of quayRuns(walls)) for (const s of run) if (s.a.s - run[0].a.s < RAMP || run[run.length - 1].b.s - s.b.s < RAMP) ends.add(s);
  // v otvoru před mostem zem nesmí vystoupit na náplavku, řeže se jako pod korunou
  const crowned = new Map(walls.map(s => [s, openTo(between(s.a, s.b, 0.5)) || clearance(s, crown, bridges) > DECK_ABOVE]));
  const keepTight = (s: Span) => narrowIslandCut(between(s.a, s.b, 0.5));
  // rezerva: koruna je hluboká 7 m a řez leží 3 m za lícem; na konci zdi těsně za ním; pod mostem ho nic nekryje
  return quayField(walls, bareShore(river), level, s => !ends.has(s) && crowned.get(s)! && !keepTight(s), 10, s => crowned.get(s) && !keepTight(s) ? (ends.has(s) ? 1.5 : 3) : 0);
}
export interface Quays { river?: AreaRec; tiles: Map<string, Span[]>; crown: Crown; /** výška ulice hned za korunou, −∞ = nízko nebo daleko */ street: Crown }
/** Rovná plynulá rampa Novotného lávky od Karlova mostu (z = 146, +1,45 m) ke Smetanovu muzeu (z = 198, +3,50 m). */
const lavkaCrownY = (z: number) => 1.45 + Math.max(0, Math.min(1, (z - 146) / 52)) * 2.05;
const isLavka = (x: number, z: number) => x > -616 && x < -594 && z >= 138 && z < 199;
/** Zdi a jejich koruna; zároveň srovná ulici za nimi, proto patří před vytvoření světa (main.ts). */
export function fitQuays(data: TerrainData, water: AreaRec[], bridges: readonly { id?: number; p: ArrayLike<number>; w: number }[] = [], marks: readonly number[] = []): Quays {
  const river = water.find(w => w.id === 19221); // OSM relace Vltavy včetně břehů ostrovů.
  const tiles = river ? quayTiles(river) : new Map<string, Span[]>(), walls = [...tiles.values()].flat();
  const under = underWalk(data, walls, bridges.find(b => b.id === LOW_WALK)?.p);
  const capLavka = () => data.heights.forEach((y, k) => {
    const x = data.x0 + k % data.nx * data.cell, z = data.z0 + Math.floor(k / data.nx) * data.cell;
    const cap = lavkaCrownY(z) - 0.2;
    if (y > cap && x >= -612 && x <= -598 && z >= 148 && z <= 192) data.heights[k] = cap;
  });
  // U Novotného lávky (šířka 8–11 m) srovnáme uzly DMR uvnitř poloostrova pod společnou rampu koruny, aby nikde neprostupovala tráva.
  capLavka();
  const before = { ...data, heights: data.heights.slice() }, land = (x: number, z: number) => sampleHeight(before, x, z);
  const nearBridge = bridges.map(({ p, w }) => withinOf(p, w / 2 + 12));
  liftQuayStreet(data, walls, under(quayCrown(walls, land)), (x, z) => nearBridge.some(near => near(x, z)), (x, z) => pointInRing(x, z, river!.p), river ? bareShore(river) : []);
  capLavka();
  const plain = quayCrown(walls, land, (x, z) => sampleHeight(data, x, z));
  // U chodníku 141493852 vede nájezd 22897804 dál od řeky. Čtyři body
  // výšek ulice byly promítnuty přes dolní chodník až na korunu u vody.
  const benes = walls.filter(({ a, b, width }) =>
    !width && a.x >= 303 && b.x <= 322 && a.z >= -846 && a.z <= -842);
  const street = streetWall(marks.filter((_, i) => {
    const k = i - i % 3;
    return marks[k] !== 0 || !benes.some(({ a, b }) => marks[k + 1] >= a.s && marks[k + 1] <= b.s);
  }));
  const lavkaSpans = walls.filter(({ a, b }) => isLavka((a.x + b.x) / 2, (a.z + b.z) / 2));
  const lavkaOf = (s: number): number | undefined => {
    for (const { a, b } of lavkaSpans) {
      if (s >= a.s - 0.05 && s <= b.s + 0.05) {
        const t = Math.max(0, Math.min(1, (s - a.s) / ((b.s - a.s) || 1)));
        return lavkaCrownY(a.z + (b.z - a.z) * t) - CROWN_ABOVE;
      }
    }
  };
  return { river, tiles, crown: under((s, width) => { const lv = !width ? lavkaOf(s) : undefined; return lv !== undefined ? lv : Math.max(plain(s, width), street(s, width)); }), street };
}
/** Je bod blíž než `r` k lomené čáře? Obálka čáry vyřadí vzdálené body bez počítání po úsecích. */
function withinOf(p: ArrayLike<number>, r: number): (x: number, z: number) => boolean {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) { x0 = Math.min(x0, p[i] - r); x1 = Math.max(x1, p[i] + r); z0 = Math.min(z0, p[i + 1] - r); z1 = Math.max(z1, p[i + 1] + r); }
  return (x, z) => {
    if (x < x0 || x > x1 || z < z0 || z > z1) return false;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) < r) return true;
    }
    return false;
  };
}
/** Lávka podél zdi pod Čechovým mostem (OSM) a výška koruny pod ní; mostovka je ve výšce 6,7 m, ulice za zdí o 2 m výš. */
const LOW_WALK = 141493836, WALK_TOP = 5.9;
/** Zem a koruna pod lávkou zůstanou pod mostovkou; od ní koruna k ulici stoupá v poměru 1 : 2. */
function underWalk(data: TerrainData, walls: readonly Span[], p: ArrayLike<number> = []): (crown: Crown) => Crown {
  const near = withinOf(p, 6), wide = withinOf(p, 8);
  const at = walls.flatMap(({ a, b, width }) => width ? [] : [0, 0.2, 0.4, 0.6, 0.8, 1].map(t => between(a, b, t))).filter(v => near(v.x, v.z)).map(v => v.s);
  if (!at.length) return crown => crown;
  data.heights.forEach((y, k) => {
    if (y > WALK_TOP && wide(data.x0 + k % data.nx * data.cell, data.z0 + Math.floor(k / data.nx) * data.cell)) data.heights[k] = WALK_TOP;
  });
  return crown => (s, width) => at.reduce((y, v) => Math.min(y, WALK_TOP + Math.abs(s - v) / 2), crown(s, width));
}
/** řez terénu u zdí; musí být hotový dřív než voda, její hloubka z něj vychází */
export function cutQuays(quays: Quays, terrain: Terrain, bridges: Collision['bridges']): void {
  // průchody k přístavním můstkům: od teď platí pro řez terénu, korunu i lampy tytéž díly
  if (bridges.quayGates?.length) for (const [key, spans] of quays.tiles) quays.tiles.set(key, cutGates(spans, bridges.quayGates));
  const { river, tiles, crown } = quays;
  const field = river && embankmentField(river, tiles, (x, z) => terrain.waterLevelNear(x, z, 16), bridges, crown);
  if (field) terrain.setQuays(field);
}
const inset = (v: Vertex, d: number) => ({ ...v, x: v.x + v.nx * d, z: v.z + v.nz * d });
/** Mostovka aspoň o tolik nad korunou jde přes ni; níž na ni navazuje a koruna by prorostla vozovkou. */
const DECK_ABOVE = 0.5;
/** o tolik smí země za korunou ležet níž (m), než se koruna rozšíří */
const DIP = 0.4;
/** průchozí výška pod mostem, kde ještě stojí madlo */
const HEADROOM = 2.2;
/** Ulice z Palackého mostu vede přes korunu zdi na náměstí ve stejné výšce: koruna i zábradlí tu mají otvor široký 26 m. */
/** Pásy pěších cest a silnic leží nejvýš 8 cm nad terénem. Dlažba horního chodníku je o kus výš, jinak jimi prosvítá. */
const WALK_LIFT = 0.085;
/** síla zvednutí podél Masarykova nábřeží; začíná dřív než plná šířka chodníku, aby ho měly i konce dílů */
const liftBlend = ({ x, z }: { x: number; z: number }, width: number) =>
  width === RASIN_WIDTH && x > -558 && x < -500 ? Math.max(0, Math.min(1, (z - 1147) / 2, (1283 - z) / 6)) : 0;
const overPaths = (col: Collision, x: number, z: number, y: number, blend: number) =>
  y + Math.max(0, col.terrain.drawnHeightAt(x, z) + WALK_LIFT - y) * blend;

/** výška desky Jiráskova mostu tam, kde vedle ní deska sama v bodě dotazu neleží */
const SEAM = 6.5;
/** posledních šest metrů před předmostím Jiráskova mostu koruna plynule sjíždí na jeho desku, aby tam chodec nescházel po schodu */
function meetBridge(col: Collision, x: number, z: number, y: number, width: number) {
  if (width !== RASIN_WIDTH || z <= 1262 || z > 1280 || x < -545 || x > -524) return y;
  const deck = col.bridges.deckAt(x, Math.max(z, 1270.25));
  return THREE.MathUtils.lerp(y, deck !== null && Math.abs(deck - y) < 0.8 ? deck + seamLift(z) : SEAM, Math.min(1, (z - 1262) / 6));
}

/** začátek mostního zábradlí severního nájezdu Jiráskova mostu (way/133330970), u něj končí zábradlí nábřeží */
const PARAPET_END = { x: -534.73, z: 1272.25 };
// Konec původní mříže držíme za sloupkem před vstupem na schody.
const STAIR_RAIL_SPAN = { x: -531.31, z: 1268.32 };

/** okraj koruny vůči desce: před koncem zábradlí nájezdu těsně nad ní, za ním pod ní, jinak po mostě vedou tenké čáry */
const seamLift = (z: number) => z > PARAPET_END.z ? -0.03 : 0.005;

const openTo = ({ x, z }: { x: number; z: number }) => { const s = PALACKEHO_FRAME.station(x, z); return s > -12 && s < 14 && Math.abs(PALACKEHO_FRAME.offset(x, z)) < 13; };
/** nejmenší výška mostovky nad korunou úseku (od líce po ulici); bez mostu nekonečno */
function clearance({ a, b, width = 0, fenced }: Span, crown: Crown, bridges: Collision['bridges']): number {
  if (fenced) return Infinity; // deska přístavního můstku začíná na hraně koruny, není to most přes ni
  let least = Infinity;
  if (openTo(between(a, b, 0.5))) return -Infinity;
  for (const t of [0, 0.5, 1]) {
    const v = between(a, b, t), { front, back, rise } = quayProfile(v, width), y = crown(v.s, width) + CROWN_ABOVE + rise;
    const offsets = width === RASIN_WIDTH && masarykBridgeWall(v)
      ? [front, front + 0.2] : [front, (front + back) / 2, back];
    for (const d of offsets) {
      const x = v.x + v.nx * d, z = v.z + v.nz * d;
      // Konzola podesty přesahuje nad dlažbu. Není to nájezd, kvůli kterému by se
      // měla odříznout celá koruna od schodů až k řece.
      if (bridges.stefanik && inStefanikLanding(x, z)) continue;
      least = Math.min(least, (bridges.deckAt(x, z) ?? Infinity) - y);
    }
  }
  return least;
}
type Edges = Map<Span, { a: boolean; b: boolean }>;
/** Díly, kde koruna na začátku (a) nebo konci (b) nemá sousední korunu stejné šířky: konec zdi, náplavka, nájezd mostu. */
export function openEdges(walls: Iterable<Span>, crowned: (s: Span) => boolean): Edges {
  const edges: Edges = new Map();
  for (const run of quayRuns(walls)) {
    const has = run.map(crowned);
    run.forEach((s, i) => { if (has[i] && !(has[i - 1] && has[i + 1])) edges.set(s, { a: !has[i - 1], b: !has[i + 1] }); });
  }
  return edges;
}
export const bareShore = (river: Pick<AreaRec, 'p' | 'holes'>) =>
  [shoreSpans(river.p, (x, z) => !quayed(x, z, selected) && !(x >= -595.5 && x <= -585.5 && z >= 191.5 && z <= 196)), ...(river.holes ?? []).map(p => shoreSpans(p, (x, z) => !reinforced(x, z)))]
    .flatMap(t => [...t.values()].flat());

type P = [number, number, number];
type Triangle = [P, P, P];
/** Výška pochozí koruny ze stejných trojúhelníků jako obraz. */
export function crownY([a, b, c]: Triangle, x: number, z: number) {
  const u = b[0] - a[0], v = b[2] - a[2], w = c[0] - a[0], h = c[2] - a[2], det = u * h - v * w;
  if (Math.abs(det) < 1e-6) return;
  const s = ((x - a[0]) * h - (z - a[2]) * w) / det, t = (u * (z - a[2]) - v * (x - a[0])) / det;
  if (s >= 0 && t >= 0 && s + t <= 1) return a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]);
}

function stoneTexture() {
  // Opakovatelná vazba kvádrů ve dvou posunutých řadách; mipmapy ztlumí spáry v dálce.
  const bytes = new Uint8Array(128 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 128; x++) {
    const col = (x + (y >= 32 ? 16 : 0)) % 128, block = (col >> 5) + (y >> 5) * 4;
    const c = col % 32 < 1 || y % 32 < 2 ? 157 : 218 + ((block * 17) % 27) + ((x * 13 + y * 7) % 7);
    bytes.set([c, c, c, 255], (y * 128 + x) * 4);
  }
  const t = new THREE.DataTexture(bytes, 128, 64); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

const smichovStone = new THREE.Color(0x918e85), smichovReveal = new THREE.Color(0x77736a), smichovDoor = new THREE.Color(0x373a38);
function smichovWall(
  span: Span, point: (t: number, d: number, h: number) => P, baseA: number, baseB: number, floorA: number, floorB: number,
  paint: (q: [P, P, P, P], c: THREE.Color, tex?: number[]) => void,
) {
  const { a, b } = span;
  const at = (t: number, d: number, y: number): P => {
    const p = point(t, d, 0); p[1] = y; return p;
  };
  const floor = (t: number) => floorA + (floorB - floorA) * t;
  const u = (t: number) => (a.s + (b.s - a.s) * t) / 3.15;
  for (const { l, r, recess } of smichovWallSlices(a.z, b.z, !!span.access)) {
    const left = recess ? floor(l) + recess.left : baseA + (baseB - baseA) * l;
    const right = recess ? floor(r) + recess.right : baseA + (baseB - baseA) * r;
    const topL = point(l, 0, -.24), topR = point(r, 0, -.24);
    paint([at(l, 0, left), at(r, 0, right), topR, topL], smichovStone,
      [u(l), left, u(r), right, u(r), topR[1], u(l), topL[1]]);
    if (!recess) continue;
    const inset = 0.26;
    paint([at(l, 0, left), at(r, 0, right), at(r, inset, right), at(l, inset, left)], smichovReveal);
    paint([at(l, inset, floor(l)), at(r, inset, floor(r)), at(r, inset, right), at(l, inset, left)], smichovDoor);
    for (const [t, h, jamb] of [[l, left, recess.jambLeft], [r, right, recess.jambRight]] as const) {
      if (jamb) paint([at(t, 0, floor(t)), at(t, inset, floor(t)), at(t, inset, h), at(t, 0, h)], smichovReveal);
    }
  }
}

/** Celý počet opakování textury, který je v každém měřítku nábřeží i násobkem délky kamene v Ultra (1,15 a 0,92 m): vzhled se zkrácením nezmění. */
export const UV_WRAP = 460;

const DEFAULT_UV = [.1, .2, .1, .2, .1, .2, .1, .2];
const WALKED = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'corridor', 'bridleway', 'platform']);
/** Automobilové vozovky (bez chodníků, kolejí, mostů a tunelů): [ax, az, bx, bz, polovina šířky]. */
function carRoadSegs(roads: readonly { t: string; w: number; p: ArrayLike<number>; bridge?: unknown; tunnel?: unknown }[] = []): Float32Array {
  const out: number[] = [];
  for (const r of roads) if (!r.bridge && !r.tunnel && !WALKED.has(r.t)) {
    const p = r.p, half = r.w / 2;
    for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i], p[i + 1], p[i + 2], p[i + 3], half);
  }
  return Float32Array.from(out);
}
/** Schody s okrajem 0,5 m ve stejném tvaru: přes ně se dotažená záplata za korunou nestaví. */
function stairSegs(roads: readonly { t: string; w: number; p: ArrayLike<number>; tunnel?: unknown }[] = []): Float32Array {
  const out: number[] = [];
  for (const r of roads) if (!r.tunnel && r.t === 'steps') {
    const p = r.p, half = r.w / 2 + 0.5;
    for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i], p[i + 1], p[i + 2], p[i + 3], half);
  }
  return Float32Array.from(out);
}
/** Předfiltr segmentů vozovek podle obálky úseku [p, q]. */
function nearbyCarRoads(roads: readonly ArrayLike<number>[], x0: number, z0: number, x1: number, z1: number): number[] {
  const minX = x0 < x1 ? x0 : x1, maxX = x0 > x1 ? x0 : x1, minZ = z0 < z1 ? z0 : z1, maxZ = z0 > z1 ? z0 : z1;
  const out: number[] = [];
  for (const list of roads) for (let i = 0; i < list.length; i += 5) {
    const ax = list[i], az = list[i + 1], bx = list[i + 2], bz = list[i + 3], r = list[i + 4];
    if ((ax > bx ? ax : bx) + r < minX || (ax < bx ? ax : bx) - r > maxX || (az > bz ? az : bz) + r < minZ || (az < bz ? az : bz) - r > maxZ) continue;
    out.push(ax, az, bx, bz, r);
  }
  return out;
}
// Krátké dotazy u koruny obvykle leží v jediném pásu. Segment se v něm
// objeví v původním pořadí a s celým dosahem krajnice.
const ROAD_BAND = 32;
function roadBands(roads: readonly Float32Array[]) {
  const bands = new Map<number, number[]>();
  for (const list of roads) for (let i = 0; i < list.length; i += 5) {
    const ax = list[i], az = list[i + 1], bx = list[i + 2], bz = list[i + 3], radius = list[i + 4];
    const first = Math.floor((Math.min(az, bz) - radius) / ROAD_BAND);
    const last = Math.floor((Math.max(az, bz) + radius) / ROAD_BAND);
    for (let band = first; band <= last; band++) {
      let entries = bands.get(band);
      if (!entries) { entries = []; bands.set(band, entries); }
      entries.push(ax, az, bx, bz, radius);
    }
  }
  return (x0: number, z0: number, x1: number, z1: number) => {
    const band = Math.floor(z0 / ROAD_BAND);
    if (band !== Math.floor(z1 / ROAD_BAND)) return nearbyCarRoads(roads, x0, z0, x1, z1);
    const entries = bands.get(band);
    return entries ? nearbyCarRoads([entries], x0, z0, x1, z1) : [];
  };
}

/** Rozdělí parametr t ∈ [0, 1] úsečky [px,pz]→[qx,qz] podle přesného průniku s automobilovými vozovkami. */
function splitByCarRoads(px: number, pz: number, qx: number, qz: number, near: readonly number[]): { t0: number; t1: number; onRoad: boolean }[] {
  if (!near.length) return [{ t0: 0, t1: 1, onRoad: false }];
  const dx = qx - px, dz = qz - pz, d2 = dx * dx + dz * dz;
  const hits: [number, number][] = [];
  const mergeDisk = (cx: number, cz: number, r2: number, span: [number, number]) => {
    const ox = px - cx, oz = pz - cz, c = ox * ox + oz * oz - r2;
    if (d2 < 1e-12) { if (c <= 0) { span[0] = Math.min(span[0], 0); span[1] = Math.max(span[1], 1); } return; }
    const b = ox * dx + oz * dz, disc = b * b - d2 * c;
    if (disc < 0) return;
    const s = Math.sqrt(disc), lo = Math.max(0, (-b - s) / d2), hi = Math.min(1, (-b + s) / d2);
    if (lo <= hi) { span[0] = Math.min(span[0], lo); span[1] = Math.max(span[1], hi); }
  };
  for (let i = 0; i < near.length; i += 5) {
    const ax = near[i], az = near[i + 1], ex = near[i + 2] - ax, ez = near[i + 3] - az, r = near[i + 4];
    const span: [number, number] = [Infinity, -Infinity];
    mergeDisk(ax, az, r * r, span);
    mergeDisk(near[i + 2], near[i + 3], r * r, span);
    const el2 = ex * ex + ez * ez;
    if (el2 > 1e-12) {
      const el = Math.sqrt(el2), clip = (num0: number, den: number, loLim: number, hiLim: number): [number, number] | null => {
        if (Math.abs(den) < 1e-12) return num0 >= loLim && num0 <= hiLim ? [0, 1] : null;
        const a = (loLim - num0) / den, b = (hiLim - num0) / den;
        return a <= b ? [a, b] : [b, a];
      };
      const ox = px - ax, oz = pz - az;
      const along = clip(ox * ex + oz * ez, dx * ex + dz * ez, 0, el2);
      const across = clip(ox * ez - oz * ex, dx * ez - dz * ex, -r * el, r * el);
      if (along && across) {
        const lo = Math.max(0, along[0], across[0]), hi = Math.min(1, along[1], across[1]);
        if (lo <= hi) { span[0] = Math.min(span[0], lo); span[1] = Math.max(span[1], hi); }
      }
    }
    if (span[0] <= span[1]) hits.push(span);
  }
  if (!hits.length) return [{ t0: 0, t1: 1, onRoad: false }];
  hits.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [hits[0]];
  for (let i = 1; i < hits.length; i++) {
    const last = merged[merged.length - 1];
    if (hits[i][0] <= last[1] + 1e-6) last[1] = Math.max(last[1], hits[i][1]);
    else merged.push(hits[i]);
  }
  const out: { t0: number; t1: number; onRoad: boolean }[] = [];
  let cur = 0;
  for (const [lo, hi] of merged) {
    if (lo - cur > 1e-5) out.push({ t0: cur, t1: lo, onRoad: false });
    if (hi - lo > 1e-5) out.push({ t0: lo, t1: hi, onRoad: true });
    cur = hi;
  }
  if (1 - cur > 1e-5) out.push({ t0: cur, t1: 1, onRoad: false });
  return out;
}

// Průchod v rubu zdi u přístaviště E. Beneše, podél pěšiny 141493857.
const benesS = (p: number[]) => (2 * (p[0] - 175.6) - (p[2] + 815.7)) / Math.sqrt(5);
const benesD = (p: number[]) => ((p[0] - 175.6) + 2 * (p[2] + 815.7)) / Math.sqrt(5);
const benesOpening = [
  (p: number[]) => benesS(p) + 1.95,
  (p: number[]) => 5.2 - benesS(p),
  (p: number[]) => benesD(p) + 1.45,
  (p: number[]) => 5.6 - benesD(p),
  (p: number[]) => 6.05 - benesS(p) - .85 * benesD(p),
];

/** Z roviny koruny vystřihne průchod, včetně interpolace UV na hranách. */
function outsideBenesOpening(polygon: number[][]): number[][][] {
  if (benesOpening.some(plane => polygon.every(p => plane(p) <= 0))) return [polygon];
  const outside: number[][][] = [];
  let inside = polygon;
  for (const plane of benesOpening) {
    const next: number[][] = [], rest: number[][] = [];
    for (let i = 0; i < inside.length; i++) {
      const a = inside[i], b = inside[(i + 1) % inside.length], da = plane(a), db = plane(b);
      (da >= 0 ? next : rest).push(a);
      if ((da >= 0) === (db >= 0)) continue;
      const t = da / (da - db), p = a.map((v, k) => v + (b[k] - v) * t);
      next.push(p);
      rest.push(p);
    }
    if (rest.length >= 3) outside.push(rest);
    inside = next;
  }
  return outside;
}

function benesEdgeRanges(a: P, b: P): [number, number][] {
  let lo = 0, hi = 1;
  for (const plane of benesOpening) {
    const da = plane(a), db = plane(b);
    if (da <= 0 && db <= 0) return [[0, 1]];
    if (da < 0) lo = Math.max(lo, da / (da - db));
    else if (db < 0) hi = Math.min(hi, da / (da - db));
  }
  if (lo >= hi) return [[0, 1]];
  const outside: [number, number][] = [];
  if (lo > 0) outside.push([0, lo]);
  if (hi < 1) outside.push([hi, 1]);
  return outside;
}

/** Jeden indexový buffer. Úseky zdi a koruny jsou na začátku, kovová výplň a sloupky na konci. */
const CECH_COVER = [[-305.2, -707.91], [-292.2, -711.45], [-292.2, -707.86], [-305.2, -704.35]] as const;
const CECH_COVER_BOX = { minX: -305.2, maxX: -292.2, minZ: -711.45, maxZ: -704.35 };

function makeChunk(spans: Span[], gates: readonly QuayGate[], frames: readonly PavingFrame[], col: Collision, crown: Crown, street: Crown, edges: Edges, streets: Iterable<StreetLines>, carRoads: readonly Float32Array[], stairs: readonly Float32Array[], floor: (tri: Triangle) => void) {
  const pos: number[] = [], colors: number[] = [], uv: number[] = [], idx: number[] = [], detail: number[] = [];
  const setts: number[] = [];
  const nearbyRoads = roadBands(carRoads), nearbyStairs = roadBands(stairs);
  let cechCover: readonly Triangle[] | undefined;
  const walls: Seg[] = [], lights: { x: number; y: number; z: number; style: LampStyle; yaw: number }[] = [];
  const quad = (p: [P, P, P, P], color: THREE.Color, indices = idx, tex?: number[]) => {
    const i = pos.length / 3;
    const p0 = p[0], p1 = p[1], p2 = p[2], p3 = p[3];
    const cr = color.r, cg = color.g, cb = color.b;
    pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], p3[0], p3[1], p3[2]);
    colors.push(cr, cg, cb, cr, cg, cb, cr, cg, cb, cr, cg, cb);
    // staničení má tisíce opakování a ve 32 bitech by z něj na pixel zbylo pár kroků, proto se zkrátí o násobek UV_WRAP
    const t = tex ?? DEFAULT_UV;
    const u0 = t[0], u1 = t[2], u2 = t[4], u3 = t[6];
    let minU = u0 < u1 ? u0 : u1;
    if (u2 < minU) minU = u2;
    if (u3 < minU) minU = u3;
    const u = Math.floor(minU / UV_WRAP) * UV_WRAP;
    uv.push(u0 - u, t[1], u1 - u, t[3], u2 - u, t[5], u3 - u, t[7]);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const face = new THREE.Color(0x918675), cap = new THREE.Color(0xab9f8c), iron = new THREE.Color(0x42544b);
  const cechDock = gates.find(g => Math.hypot(g.x + 309.35, g.z + 702.61) < 0.1);
  // Dolní nástup OSM 141493836 vede pod horní vozovkou. U můstku se
  // dlažba opírá o dolní chodník a po obou stranách plynule navazuje na zeď.
  const dockBlend = (v: Vertex, width: number) => !width && cechDock
    ? 1 - THREE.MathUtils.smoothstep(Math.hypot(v.x - cechDock.x, v.z - cechDock.z), 13, 30) : 0;
  const dockRear = (x: number, z: number, y: number, width: number) => {
    if (width || !cechDock) return y;
    const { lerp, smoothstep } = THREE.MathUtils;
    const pier = 1 - smoothstep(Math.hypot(x + 320.45, z + 705.29), 2.4, 5);
    // Od lampy za druhý konec lávky sahá dolní chodník těsně k vyšší zdi.
    // Hrana dlažby kopíruje podélný vzestup břehu a nepřebírá výšku ulice nad ním.
    const distanceBehindShore = -708.9 - (x + 292) * 0.235 - z;
    const shore = smoothstep(x, -298, -292) * (1 - smoothstep(x, -264, -256))
      * smoothstep(distanceBehindShore, 0.9, 1.8);
    const lowerWalk = cechDock.y + 0.14 + (x + 292) * 0.06;
    return lerp(lerp(y, Math.min(y, cechDock.y + 0.1), pier), Math.min(y, lowerWalk), shore);
  };
  const section = (v: Vertex, profile: ReturnType<typeof quayProfile>, width: number) => {
    const level = col.terrain.waterLevelAt(v.x - v.nx * 5, v.z - v.nz * 5);
    const { rise, smichov } = profile, ground = (d: number) => col.groundAt(v.x + v.nx * d, v.z + v.nz * d, -Infinity).y;
    // za zdí v úzkém kanálu je země nízko (liftQuayStreet), koruna tam sahá dál až k rovné ulici
    let back = profile.back, land = ground(back);
    const road = street(v.s, width), dock = dockBlend(v, width);
    if (!width && !smichov && road === -Infinity && land < crown(v.s) - DIP) for (let d = back + 1; d <= back + 4; d++) {
      const y = ground(d);
      if (y >= crown(v.s) - DIP) { back = d; land = y; break; }
    }
    const walk = width === RASIN_WIDTH && masarykSidewalk(v);
    const bankTop = crown(v.s, width) + CROWN_ABOVE;
    const curbTop = Math.max(ground(back), road) + CROWN_ABOVE;
    const crownBlend = walk ? Math.min(walk.blend, Math.max(0, (v.z - 1167) / 15)) : 0;
    let top = Math.max(level + 1.35, THREE.MathUtils.lerp(bankTop, curbTop, crownBlend));
    const lift = liftBlend(v, width);
    if (lift) for (let d = profile.front, end = walk ? walk.kerb : profile.front + 3; d < end + 0.5; d += 0.5) {
      const k = Math.min(d, end);
      top = overPaths(col, v.x + v.nx * k, v.z + v.nz * k, top, lift);
    }
    let backY = !width && isLavka(v.x, v.z) ? Math.max(level + 1.35, lavkaCrownY(v.z + v.nz * back)) : Math.max(level + 1.35, Math.max(land, road) + CROWN_ABOVE);
    if (dock) backY = THREE.MathUtils.lerp(backY, Math.max(level + 1.35, land + CROWN_ABOVE), dock);
    const rasin = width === RASIN_WIDTH && rasinSidewalk(v);
    if (rasin) {
      const streetY = rasin.height + CROWN_ABOVE;
      back = THREE.MathUtils.lerp(back, Math.max(profile.front + .6, rasin.kerb), rasin.blend);
      backY = THREE.MathUtils.lerp(backY, streetY, rasin.blend);
      top = THREE.MathUtils.lerp(top + rise, streetY, rasin.blend) - rise;
    }
    // zeď končí těsně pod vozovkou, která na ni navazuje
    const deck = col.bridges.deckAt(v.x + v.nx * profile.front, v.z + v.nz * profile.front);
    let full = smichov ? top + (smichov.crown - top) * smichov.blend : top + rise;
    if (dock) full = THREE.MathUtils.lerp(full, Math.min(full, cechDock!.y), dock);
    const y = deck !== null && Math.abs(deck - full) < 0.8 ? Math.min(full, deck - 0.1) : full;
    return { base: level - .6, level, back, backY, y: meetBridge(col, v.x + v.nx * profile.front, v.z + v.nz * profile.front, y, width) };
  };
  /** kamenné čelo pod hranou koruny až do země, i s kolizí tam, kam by se dalo vejít nebo zajet */
  const cheek = (p: P, q: P) => {
    const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
    if (len < 1e-4) return;
    const at = (t: number): P => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    // Vyvýšenou silnici (raisedRoads bez korun opěrných zídek) bereme jen v přesném průniku s automobilovou vozovkou.
    const near = nearbyRoads(p[0], p[2], q[0], q[2]);
    const parts = splitByCarRoads(p[0], p[2], q[0], q[2], near);
    for (const { t0, t1, onRoad } of parts) {
      const n = Math.max(1, Math.ceil((t1 - t0) * len / 2));
      const landAt = (u: number, v: P) => {
        const base = col.groundAt(v[0], v[2], -Infinity).y;
        if (!onRoad) return base;
        // Při float32 zaokrouhlení okraje silnice posuneme vzorek o zlomek milimetru dovnitř úseku.
        const inset = Math.min(1e-3 / len, (t1 - t0) * 0.25);
        const pIn = at(Math.max(t0 + inset, Math.min(t1 - inset, u)));
        const raised = col.raisedRoadAt(pIn[0], pIn[2], pIn[1]);
        return raised > base ? raised : base;
      };
      const edge = Array.from({ length: n + 1 }, (_, i) => { const u = t0 + (t1 - t0) * i / n, v = at(u); return { v, land: landAt(u, v) }; });
      for (let i = 0; i < n; i++) {
        const { v: l, land: a } = edge[i], { v: r, land: b } = edge[i + 1], gap = Math.max(l[1] - a, r[1] - b);
        if (gap <= CROWN_ABOVE + .02) continue;
        const u = Math.hypot(l[0] - p[0], l[2] - p[2]) / 5, w = Math.hypot(r[0] - p[0], r[2] - p[2]) / 5, low = (y: number, land: number) => Math.min(y, land) - .3;
        quad([[l[0], low(l[1], a), l[2]], [r[0], low(r[1], b), r[2]], r, l], face, idx, [u, low(l[1], a), w, low(r[1], b), w, r[1], u, l[1]]);
        // nižší hranu hráč překročí
        if (gap > .6) walls.push({ ax: l[0], az: l[2], bx: r[0], bz: r[2], base: Math.min(a, b) - .3, top: Math.min(l[1], r[1]) - .05, id: -1 });
      }
    }
  };
  for (const rawSpan of spans) {
    const smx = (rawSpan.a.x + rawSpan.b.x) / 2, smz = (rawSpan.a.z + rawSpan.b.z) / 2;
    const fixEast = !rawSpan.width && isLavka(smx, smz) && rawSpan.a.z > rawSpan.b.z + 1 && smx > -608;
    const span = fixEast ? (() => {
      const len = Math.hypot(rawSpan.b.x - rawSpan.a.x, rawSpan.b.z - rawSpan.a.z) || 1;
      let nx = (rawSpan.b.z - rawSpan.a.z) / len, nz = -(rawSpan.b.x - rawSpan.a.x) / len;
      if (nx > 0) { nx = -nx; nz = -nz; }
      return { ...rawSpan, a: { ...rawSpan.a, nx, nz }, b: { ...rawSpan.b, nx, nz } };
    })() : rawSpan;
    const w = span.width ?? 0, profileA = quayProfile(span.a, w), profileB = quayProfile(span.b, w);
    const near = linesNear(streets, span.a, span.b, Math.max(profileA.front, profileB.front));
    const A = section(span.a, profileA, w), B = section(span.b, profileB, w);
    const wallA = A.y, wallB = B.y;
    if (span.apron) { A.y = gateLevel(span.a, A.y, gates); B.y = gateLevel(span.b, B.y, gates); }
    addPromenade(span, col, A.y, B.y, (q, c, uv, near, cobbled) => {
      if (cobbled) setts.push(pos.length / 3);
      quad(q, c, near ? detail : idx, uv);
    }, floor, walls);
    if (span.island) continue;
    const a = inset(span.a, profileA.front), b = inset(span.b, profileB.front);
    // Vzor dlažby leží ve vodorovné rovině podél zdi, u průchodu má celé okolí jednu soustavu a na jejím konci jednu spáru.
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, reach = gates.map((g) => Math.hypot(g.x - mx, g.z - mz));
    const f = (span.apron && frames[reach.indexOf(Math.min(...reach))]) || pavingFrame(span), inland = Math.sign(a.nx * f.tz - a.nz * f.tx);
    const joints = ([x, , z]: P) => { const dx = x - f.x, dz = z - f.z; return [(f.s + dx * f.tx + dz * f.tz) / 4, (dx * f.tz - dz * f.tx) * inland * 5 / 7]; };
    // Řez terénu pod přístupem k lávce je skrytý po obou stranách.
    // Nízká krytina řezu používá spáry koruny. Má samostatnou oporu u země.
    if (!w && cechDock && Math.abs(span.a.x + 300.7833) < 0.02 && Math.abs(span.a.z + 706.75) < 0.02) {
      const foot = (x: number, z: number): P => [x, Math.min(cechDock.y - .28, col.terrain.drawnHeightAt(x, z) + .035), z];
      const [a, b, c, d] = CECH_COVER.map(([x, z]) => foot(x, z));
      const infill: [P, P, P, P] = [a, b, c, d];
      quad(infill, cap, idx, infill.flatMap(joints));
      cechCover = [[a, b, c], [a, c, d]];
    }
    const point = (t: number, d: number, h: number): P => [a.x + (b.x - a.x) * t + (a.nx + (b.nx - a.nx) * t) * d,
    A.y + (B.y - A.y) * t + h, a.z + (b.z - a.z) * t + (a.nz + (b.nz - a.nz) * t) * d];
    const footA = point(0, 0, 0), footB = point(1, 0, 0); footA[1] = A.base; footB[1] = B.base;
    const cutStairs = !!col.bridges.jiraskuvStairs && w === RASIN_WIDTH && Math.min(a.z, b.z) < 1275 && Math.max(a.z, b.z) > 1267
      && Math.min(a.x, b.x) < -530 && Math.max(a.x, b.x) > -536;
    const aroundStairs = (q: [P, P, P, P], c: THREE.Color, uv = DEFAULT_UV, walkable = false) => {
      const corners = cutStairs ? q.map((p, i) => [...p, uv[2 * i], uv[2 * i + 1]]) : null;
      const parts = corners && outsideStairOpening(corners);
      if (!parts || (parts.length === 1 && parts[0] === corners)) {
        quad(q, c, idx, uv);
        if (walkable) { floor([q[0], q[1], q[2]]); floor([q[0], q[2], q[3]]); }
        return;
      }
      for (const part of parts) for (let i = 2; i < part.length; i++) {
        const tri = [part[0], part[i - 1], part[i]];
        const [a, b, d] = tri.map(v => v.slice(0, 3) as P);
        quad([a, b, d, d], c, idx, [...tri.flatMap(v => v.slice(3)), ...part[i].slice(3)]);
        if (walkable) floor([a, b, d]);
      }
    };
    if (w === RASIN_WIDTH) {
      const floorA = promenadeLevels(span.a, w, col.terrain).inner, floorB = promenadeLevels(span.b, w, col.terrain).inner;
      vaultWall(a, b, point, A.base, B.base, floorA, floorB, (q, c, uv) => aroundStairs(q, c, uv));
    } else if (profileA.smichov || profileB.smichov) {
      const { inner: floorA } = promenadeLevels(span.a, w, col.terrain), { inner: floorB } = promenadeLevels(span.b, w, col.terrain);
      smichovWall(span, point, A.base, B.base, floorA, floorB, (q, c, uv) => quad(q, c, idx, uv));
    }
    else quad([footA, footB, point(1, 0, -.24), point(0, 0, -.24)], face, idx,
      [a.s / 5, A.base, b.s / 5, B.base, b.s / 5, B.y - .24, a.s / 5, A.y - .24]);
    aroundStairs([point(0, -.12, -.24), point(1, -.12, -.24), point(1, -.12, 0), point(0, -.12, 0)], cap, DEFAULT_UV);
    // Zadní hrana jde podél vozovky a kolejí; body po 2 m, ale rovná hrana zůstane jedním čtyřúhelníkem.
    // obrubník Masarykova nábřeží se láme i uvnitř dílu, proto tam má zadní hrana hustší body
    const walkSpan = w === RASIN_WIDTH && !!masarykSidewalk(between(span.a, span.b, 0.5));
    const rows = Math.max(1, Math.ceil((span.b.s - span.a.s) / (walkSpan ? 0.5 : 2))), smichov = !!(profileA.smichov || profileB.smichov);
    const streetPoint = (t: number): P => {
      const v = between(span.a, span.b, t), front = profileA.front + (profileB.front - profileA.front) * t, usual = A.back + (B.back - A.back) * t;
      // nad klenbami u Palackého náměstí je líc o 1,8 m výš než ulice: koruna se svažuje nejvýš ve sklonu 0,35,
      // ale neroztahuje se dál na vozovku, než je pro ten sklon nutné (nesmí překrýt way/200172057); jinde zůstává edge beze změny
      const rasin = w === RASIN_WIDTH && rasinSidewalk(v);
      const rise = profileA.rise + (profileB.rise - profileA.rise) * t;
      const walk = w === RASIN_WIDTH && masarykSidewalk(v);
      const candidate = near.length ? streetEdge(v, front, near) : Infinity;
      const kerb = walk ? THREE.MathUtils.lerp(Math.min(candidate, usual), walk.kerb, walk.blend) : candidate;
      // `usual` je tětiva mezi konci dílu, zalomený obrubník chodníku o ni nesmí přijít
      const edge = streetBack(front, walk ? Math.max(usual, kerb) : usual, kerb, !w && !smichov);
      let back = rise > 0 ? Math.min(usual, Math.max(edge, front + rise / 0.35)) : edge;
      if (rasin) {
        back = THREE.MathUtils.lerp(back, Math.max(front + .6, rasin.kerb), rasin.blend);
        return [v.x + v.nx * back, A.backY + (B.backY - A.backY) * t, v.z + v.nz * back];
      }
      let seam: number | null = null;
      if (w === RASIN_WIDTH && masarykBridgeWall(v)) {
        // Koruna se dotkne nájezdu, dlažba ani její kolize nepokračují pod jeho vozovkou.
        const top = A.y + (B.y - A.y) * t;
        for (let d = front + 0.4; d < back; d += 0.1) {
          const deck = col.bridges.deckAt(v.x + v.nx * d, v.z + v.nz * d);
          if (deck !== null && Math.abs(deck - top) < .8) { back = d; seam = deck + seamLift(v.z + v.nz * d); break; }
        }
      }
      const x = v.x + v.nx * back, z = v.z + v.nz * back;
      if (!walk && Math.abs(back - usual) < 0.01) return [x, dockRear(x, z, A.backY + (B.backY - A.backY) * t, w), z];
      const land = col.groundAt(x, z, -Infinity).y;
      const road = THREE.MathUtils.lerp(Math.max(land, street(v.s, w)), land, dockBlend(v, w));
      const ground = Math.max(A.level + (B.level - A.level) * t + 1.35, road + CROWN_ABOVE);
      const top = A.y + (B.y - A.y) * t;
      // V celé ploše u přechodu drží výšku horní chodník. Vzorek DMR na
      // zadní hraně může jinak na krátkém úseku vytvořit schod uvnitř pásu.
      if (seam !== null) return [x, seam, z];
      const y = meetBridge(col, x, z, overPaths(col, x, z, walk ? THREE.MathUtils.lerp(ground, top, walk.blend) : ground, liftBlend(v, w)), w);
      return [x, dockRear(x, z, y, w), z];
    };
    const rear = (t: number): P => {
      const q = streetPoint(t);
      if (!col.bridges.stefanik || q[0] < 397 || q[0] > 414 || q[2] < -870 || q[2] > -857) return q;
      // Mezi nábřežím a řekou musí zbýt místo na obrátku schodů. Rub zdi
      // ustoupí podél hrany podesty a u obou konců se vrátí k chodníku.
      const p = point(t, -.12, 0), limit = -857.7 - 0.15 * (q[0] - 404);
      const blend = Math.min(1, (q[0] - 397) / 3, (414 - q[0]) / 3);
      if (q[2] >= limit || p[2] <= limit) return q;
      const k = blend * (limit - q[2]) / (p[2] - q[2]);
      return [q[0] + k * (p[0] - q[0]), q[1] + blend * (Math.min(q[1], 9.8) - q[1]), q[2] + k * (p[2] - q[2])];
    };
    const back = Array.from({ length: rows + 1 }, (_, i) => rear(i / rows));
    const straight = back.every((p, i) => p.every((y, k) => Math.abs(y - (back[0][k] + (back[rows][k] - back[0][k]) * i / rows)) < (walkSpan ? 0.01 : 0.1)));
    /** líc a zadní hrana koruny; u průchodu se obě srovnají s deskou můstku */
    const ends = (t: number): [P, P] => {
      const i = Math.min(rows - 1, Math.floor(t * rows)), f = straight ? t : t * rows - i, [p, q] = straight ? [back[0], back[rows]] : [back[i], back[i + 1]];
      return [point(t, -.12, 0), p.map((y, k) => y + (q[k] - y) * f) as P];
    };
    /** bod koruny `d` metrů za lícem (nejdál na zadní hraně) */
    const paved = ([p, q]: [P, P], t: number, d: number): P => {
      const wide = Math.hypot(q[0] - p[0], q[2] - p[2]), k = Math.min(1, (d + .12) / wide), front = span.apron ? wallA + (wallB - wallA) * t : p[1];
      const v = p.map((c, n) => c + (q[n] - c) * k) as P;
      v[1] = front + (q[1] - front) * k;
      if (span.apron) v[1] = gateLevel({ x: v[0], z: v[2] }, v[1], gates);
      return v;
    };
    const cross = (t: number): [P, P] => { const e = ends(t); return [paved(e, t, -.12), paved(e, t, Infinity)]; };
    // Za odsazeným rubem u schodů zůstává původní terén. Dlažba spodní
    // úrovně sahá jen mezi novou a původní hranu zdi, s vlastní pochozí plochou.
    if (col.bridges.stefanik && smx > 390 && smx < 421 && smz > -870 && smz < -845) {
      // Na z = −860 se láme mřížka břehu. Dlouhá dlaždice napříč
      // přes hranu by zůstala pod trávou. Řez patří i na rub zdi v obou rozích.
      const ridge = -860;
      const base = (x: number, z: number): P => [x, col.terrain.drawnHeightAt(x, z) + CROWN_ABOVE, z];
      const row = (wall: P, street: P) => {
        const [x, , z] = wall, [u, , v] = street;
        const bend = z > ridge && v < ridge ? base(x + (u - x) * (z - ridge) / (z - v), ridge) : base(x, z);
        return [base(x, z), bend, base(u, v)];
      };
      const strip = [];
      for (let i = 0; i <= rows; i++) {
        const wall = back[i], street = streetPoint(i / rows);
        if (i && (wall[2] - ridge) * (back[i - 1][2] - ridge) < 0) {
          const t = (ridge - back[i - 1][2]) / (wall[2] - back[i - 1][2]);
          const cut = (a: P, b: P): P => [a[0] + t * (b[0] - a[0]), 0, a[2] + t * (b[2] - a[2])];
          strip.push(row(cut(back[i - 1], wall), cut(streetPoint((i - 1) / rows), street)));
        }
        strip.push(row(wall, street));
      }
      for (let i = 1; i < strip.length; i++) for (let j = 0; j < 2; j++) {
        const l = strip[i - 1], r = strip[i], p = l[j], s = r[j], o = r[j + 1], q = l[j + 1];
        if (s[2] === o[2] && p[2] === q[2]) continue;
        const top: [P, P, P, P] = [p, s, o, q];
        quad(top, cap, idx, top.flatMap(joints));
        if (s[2] !== o[2]) floor([p, s, o]);
        if (p[2] !== q[2]) floor([p, o, q]);
      }
    }
    /** pás koruny mezi t a u; u průchodu klesá dlažba k ulici po řadách */
    const apronOut = (v: P, ux: number, uz: number, tail = false): P | null => {
      const h0 = col.terrain.heightAt(v[0], v[2]), d0 = col.terrain.drawnHeightAt(v[0], v[2]);
      // Jen kde koruna sedí v rovině s heightAt, ale vykreslený trojúhelník klesá pod ni (např. Smetanovo nábřeží u z = 469).
      // Skutečné převýšení zdi (other-412-402 apod.) ani souvislý chodník nemění.
      // `tail` = dotažení konce už rozdělané záplaty, až tam, kde se kresba potká se zemí (viz apronAt).
      if (h0 - d0 <= (tail ? 0.01 : 0.1) || v[1] - h0 > (tail ? 0.4 : 0.3) || v[1] - d0 <= CROWN_ABOVE + 0.04) return null;
      // 2,4 m: šikmo k mřížce terénu dosáhne kreslená zem ulice až za 1,6 m (−462; −330).
      const far = tail ? 3.6 : 2.4;
      const roadNear = nearbyRoads(v[0], v[2], v[0] + ux * far, v[2] + uz * far);
      const roadStop = roadNear.length ? (splitByCarRoads(v[0], v[2], v[0] + ux * far, v[2] + uz * far, roadNear).find(s => s.onRoad)?.t0 ?? 1) * far : far;
      if (roadStop < 0.05) return null;
      // Koruna může stát o kus výš než země: dlažba stačí tam, kde kreslený terén dosáhne skutečné výšky,
      // jinak by cíl odvozený od koruny nedosáhl nikdy (klíny u −462; −330 a −510; −220).
      const target = Math.min(v[1] - CROWN_ABOVE - 0.01, col.terrain.heightAt(v[0] + ux * roadStop, v[2] + uz * roadStop) - 0.02);
      if (v[1] - target > (tail ? 0.45 : 0.35)) return null;
      let dist = 0, reached = false;
      for (let step = 0.1; step <= roadStop + 1e-6; step += 0.1) {
        const s = Math.min(step, roadStop), x = v[0] + ux * s, z = v[2] + uz * s;
        dist = s;
        if (col.terrain.drawnHeightAt(x, z) >= target) { reached = true; break; }
      }
      if (!reached || dist < 0.05) return null;
      const x = v[0] + ux * dist, z = v[2] + uz * dist;
      const yEnd = Math.min(v[1], Math.max(col.terrain.drawnHeightAt(x, z), col.terrain.heightAt(x, z)) + 0.005);
      return [x, yEnd, z];
    };
    /** Záplata ve vzorku v; (ex, ez) je jednotkový směr hrany koruny. Kde přísné meze nestačí, ale od vzorku
        vede po hraně souvislá řada k místu se záplatou, dotáhne ji mírnějšími, ať nekončí uprostřed díry. */
    const apronAt = (v: P, ux: number, uz: number, ex: number, ez: number): { end: P; tail: boolean } | null => {
      const strict = apronOut(v, ux, uz);
      if (strict) return { end: strict, tail: false };
      const tail = apronOut(v, ux, uz, true);
      if (!tail) return null;
      for (const side of [-0.5, 0.5]) for (let k = 1; k <= 8; k++) {
        const w: P = [v[0] + ex * side * k, v[1], v[2] + ez * side * k];
        if (apronOut(w, ux, uz)) return { end: tail, tail: true };
        if (!apronOut(w, ux, uz, true)) break;
      }
      return null;
    };
    // U čapadla na Smetanově nábřeží končí dlažba u propadlého trojúhelníku
    // terénu, jehož povrch se s výškou ulice srovná až kolem x = −600.
    const capadlo = !span.width && Math.abs(span.a.x + 610.54) < .02 && Math.abs(span.a.z - 553.1) < .02;
    const alsovo = !span.width && Math.abs(span.a.x + 516.433) < .02 && Math.abs(span.a.z + 224.267) < .02;
    const edgeEnd = (v: P, ux: number, uz: number, ex: number, ez: number) => {
      const [x, , z] = v;
      if (capadlo) {
        const reach = THREE.MathUtils.smoothstep(z, 551.7, 552.4) * (1 - THREE.MathUtils.smoothstep(z, 559.3, 560.4));
        if (reach > 0) {
          const dx = (-600 - x) * reach;
          const bx = x + dx, bz = z + dx * uz / ux;
          return { end: [bx, col.terrain.heightAt(bx, bz) + .015, bz] as P, tail: true };
        }
      }
      const usual = apronAt(v, ux, uz, ex, ez);
      // Na Alšově nábřeží končí poslední řada záplaty u pěšiny od schodů
      // o jeden vzorek dřív, než se kreslený terén s dlažbou setká.
      if (usual || !alsovo || z < -220.05 || z > -219.5) return usual;
      const d = .29 * (1 - Math.abs(z + 219.86) / .37);
      const bx = x + ux * d, bz = z + uz * d;
      return { end: [bx, col.terrain.drawnHeightAt(bx, bz) + .04, bz] as P, tail: true };
    };
    const closeSlit = (l: P, r: P, t: number, u: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(r[0] - l[0], r[2] - l[2]) / 0.5));
      for (let i = 0; i < n; i++) {
        const f0 = i / n, f1 = (i + 1) / n;
        const p0: P = [l[0] + (r[0] - l[0]) * f0, l[1] + (r[1] - l[1]) * f0, l[2] + (r[2] - l[2]) * f0];
        const p1: P = [l[0] + (r[0] - l[0]) * f1, l[1] + (r[1] - l[1]) * f1, l[2] + (r[2] - l[2]) * f1];
        const v0 = between(span.a, span.b, t + (u - t) * f0), nLen0 = Math.hypot(v0.nx, v0.nz) || 1;
        const v1 = between(span.a, span.b, t + (u - t) * f1), nLen1 = Math.hypot(v1.nx, v1.nz) || 1;
        const len = Math.hypot(r[0] - l[0], r[2] - l[2]) || 1, ex = (r[0] - l[0]) / len, ez = (r[2] - l[2]) / len;
        const o0 = edgeEnd(p0, v0.nx / nLen0, v0.nz / nLen0, ex, ez), o1 = edgeEnd(p1, v1.nx / nLen1, v1.nz / nLen1, ex, ez);
        if (!o0 && !o1) continue;
        const q0 = o0?.end ?? p0, q1 = o1?.end ?? p1, checkStairs = o0?.tail || o1?.tail;
        // Přesný test průniku celé plochy čtyřúhelníku [p0, p1, q1, q0] s pouzdry vozovek (vzdálenost osy k ploše <= r).
        const quadHitsRoad = (poly: readonly P[]) => {
          const minX = Math.min(...poly.map(p => p[0])), maxX = Math.max(...poly.map(p => p[0]));
          const minZ = Math.min(...poly.map(p => p[2])), maxZ = Math.max(...poly.map(p => p[2]));
          const roads = nearbyRoads(minX, minZ, maxX, maxZ);
          const rn = checkStairs ? roads.concat(nearbyStairs(minX, minZ, maxX, maxZ)) : roads;
          if (!rn.length) return false;
          const ptSegD2 = (px: number, pz: number, ax: number, az: number, bx: number, bz: number) => {
            const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
            const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
            return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
          };
          const inPoly = (px: number, pz: number) => {
            let pos = false, neg = false;
            for (let k = 0; k < 4; k++) {
              const a = poly[k], b = poly[(k + 1) & 3];
              const c = (b[0] - a[0]) * (pz - a[2]) - (b[2] - a[2]) * (px - a[0]);
              if (c > 1e-9) pos = true; else if (c < -1e-9) neg = true;
            }
            return !(pos && neg);
          };
          const segCross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) => {
            const s = (cx - ax) * (bz - az) - (cz - az) * (bx - ax), t = (dx - ax) * (bz - az) - (dz - az) * (bx - ax);
            const u = (ax - cx) * (dz - cz) - (az - cz) * (dx - cx), v = (bx - cx) * (dz - cz) - (bz - cz) * (dx - cx);
            return s * t <= 0 && u * v <= 0 && (Math.abs(s) + Math.abs(t) + Math.abs(u) + Math.abs(v) > 1e-12);
          };
          for (let j = 0; j < rn.length; j += 5) {
            const ax = rn[j], az = rn[j + 1], bx = rn[j + 2], bz = rn[j + 3], r2 = rn[j + 4] * rn[j + 4];
            if (inPoly(ax, az) || inPoly(bx, bz)) return true;
            for (let k = 0; k < 4; k++) {
              const c = poly[k], d = poly[(k + 1) & 3];
              if (segCross(ax, az, bx, bz, c[0], c[2], d[0], d[2])) return true;
              if (ptSegD2(c[0], c[2], ax, az, bx, bz) <= r2) return true;
              if (ptSegD2(ax, az, c[0], c[2], d[0], d[2]) <= r2 || ptSegD2(bx, bz, c[0], c[2], d[0], d[2]) <= r2) return true;
            }
          }
          return false;
        };
        const patch: [P, P, P, P] = [p0, p1, q1, q0];
        if (quadHitsRoad(patch)) continue;
        quad(patch, cap, idx, patch.flatMap(joints));
        if (o0 && o1) { floor([p0, p1, q1]); floor([p0, q1, q0]); }
        else if (o0) floor([p0, p1, q0]);
        else floor([p0, p1, q1]);
      }
    };
    // U jižního předmostí zůstává mezi rubem koruny a vysokým chodníkem skutečná
    // spára. Obě horní hrany jsou mělký schod, zem uvnitř je o 5,5 m níž.
    const closePalackehoSeam = (l: P, r: P) => {
      const firstZ = 1629.65, lastZ = 1632.1;
      const dz = r[2] - l[2];
      if (w !== RASIN_WIDTH || Math.abs(dz) < 1e-6 || Math.max(l[2], r[2]) < firstZ
          || Math.min(l[2], r[2]) > lastZ || Math.max(l[0], r[0]) < -532 || Math.min(l[0], r[0]) > -530) return;
      const lo = Math.max(firstZ, Math.min(l[2], r[2])), hi = Math.min(lastZ, Math.max(l[2], r[2]));
      const edgeX = -530.02, step = 0.006, overlap = 0.018;
      const count = Math.max(1, Math.ceil((hi - lo) / 0.05));
      const row = (z: number) => {
        const t = (z - l[2]) / dz, x = l[0] + (r[0] - l[0]) * t, y = l[1] + (r[1] - l[1]) * t;
        const raised = (u: number) => col.raisedRoadAt(u, z, y);
        const hasWalk = (h: number) => Math.abs(h - y) < 0.25;
        if (!hasWalk(raised(edgeX))) return null;

        // Od chodníku najdi nepokrytý pás až ke koruně nebo k dalšímu kusu
        // vysokého chodníku. Přesahy leží pod původními plochami.
        let east = edgeX;
        while (east - step > x && hasWalk(raised(east - step))) east -= step;
        const gap = east - step > x;
        const eastX = Math.max(x, east) + overlap, eastY = raised(eastX);
        if (!hasWalk(eastY)) return null;
        const lift = col.footLift(eastX, z, eastY);
        // I když pod spárou přečnívá úzký kus vyvýšené vozovky, vrchní
        // dlažba navazuje až na korunu. Žádné zahloubené mezilehlé dno.
        return { west: [x - overlap, y - 0.003, z] as P, east: [eastX, eastY + lift - 0.006, z] as P, gap };
      };
      let previous = row(lo);
      for (let i = 1; i <= count; i++) {
        const current = row(lo + (hi - lo) * i / count);
        if (previous && current && (previous.gap || current.gap)) {
          const patch: [P, P, P, P] = [previous.west, current.west, current.east, previous.east];
          quad(patch, cap, idx, patch.flatMap(joints));
          floor([patch[0], patch[1], patch[2]]);
          floor([patch[0], patch[2], patch[3]]);
        }
        previous = current;
      }
    };
    const lay = (t: number, u: number) => {
      const cutBenes = !w && smx > 166 && smx < 187 && smz > -816 && smz < -801;
      const cuts = [t, ...(straight ? [] : back.map((_, i) => i / rows).filter((c) => c > t + 1e-6 && c < u - 1e-6)), u];
      const depths = [-.12, ...(span.apron ? GATE_ROWS : []), Infinity];
      for (let i = 1; i < cuts.length; i++) {
        const l = cuts[i - 1], r = cuts[i], el = ends(l), er = ends(r);
        for (let n = 1; n < depths.length; n++) {
          const p = paved(el, l, depths[n - 1]), s = paved(er, r, depths[n - 1]), o = paved(er, r, depths[n]), q = paved(el, l, depths[n]);
          if (Math.max(Math.hypot(q[0] - p[0], q[2] - p[2]), Math.hypot(o[0] - s[0], o[2] - s[2])) < 1e-3) continue; // koruna je tu užší
          const top: [P, P, P, P] = [p, s, o, q];
          if (!cutBenes) { aroundStairs(top, cap, top.flatMap(joints), true); continue; }
          const polygon = top.map(p => [...p, ...joints(p)]);
          if (benesOpening.some(plane => polygon.every(p => plane(p) <= 0))) {
            aroundStairs(top, cap, top.flatMap(joints), true);
            continue;
          }
          // Ponech úhlopříčku původního čtyřúhelníku: okolní výška se nesmí změnit.
          const parts = [[polygon[0], polygon[1], polygon[2]], [polygon[0], polygon[2], polygon[3]]]
            .flatMap(outsideBenesOpening);
          for (const part of parts) {
            const points = part.map(v => v.slice(0, 3) as P);
            for (let i = 2; i < part.length; i++) {
              const triangle: Triangle = [points[0], points[i - 1], points[i]];
              quad([...triangle, triangle[2]], cap, idx, [part[0], part[i - 1], part[i], part[i]].flatMap(v => v.slice(3)));
              floor(triangle);
            }
            for (let i = 0; i < points.length; i++) {
              const a = points[i], b = points[(i + 1) % points.length];
              if (benesOpening.every(plane => plane(a) >= -1e-6 && plane(b) >= -1e-6)
                  && benesOpening.some(plane => Math.abs(plane(a)) < 1e-6 && Math.abs(plane(b)) < 1e-6)) cheek(a, b);
            }
          }
        }
        if (!(!span.width && isLavka(mx, mz))) {
          const bl = cross(l)[1], br = cross(r)[1];
          const segments = cutBenes ? benesEdgeRanges(bl, br) : [[0, 1]];
          for (const [a, b] of segments) {
            const at = (t: number): P => bl.map((x, i) => x + (br[i] - x) * t) as P;
            const p = at(a), q = at(b);
            cheek(p, q);
            closePalackehoSeam(p, q);
            closeSlit(p, q, l + a * (r - l), l + b * (r - l));
          }
        }
      }
    };
    // V napojení mostovky nesmí stát madlo přes vozovku ani pochozí pás prorůstat nájezdem.
    const room = clearance(span, crown, col.bridges);
    if (room <= DECK_ABOVE) {
      // Úzká lávka nebo schody zaberou jen kousek dílu, vedle nich koruna zůstane.
      const n = Math.ceil(b.s - a.s);
      const free = Array.from({ length: n }, (_, i) => clearance({ ...span, a: between(span.a, span.b, i / n), b: between(span.a, span.b, (i + 1) / n) }, crown, col.bridges) > DECK_ABOVE);
      for (let i = 0; i < n; i++) if (free[i]) {
        let j = i; while (j + 1 < n && free[j + 1]) j++;
        const [p, q] = cross(i / n), [r, t] = cross((j + 1) / n);
        lay(i / n, (j + 1) / n);
        // i na hranici dílu: soused tam může mít mostovku; když koruna pokračuje, čelo zůstane skryté pod ní
        cheek(p, q); cheek(r, t);
        i = j;
      }
      continue;
    }
    lay(0, 1);
    const edge = edges.get(rawSpan);
    if (edge?.a) cheek(...cross(0));
    if (edge?.b) cheek(...cross(1));
    if (room < HEADROOM) continue;
    const strip = (t: number, u: number, h: number, j: number, width: number, color = iron) => {
      quad([point(t, .2, h), point(u, .2, j), point(u, .2, j + width), point(t, .2, h + width)], color, detail);
    };
    if (span.opening) { // volný přechod z horní podesty přes korunu zdi, u můstku mezi dvěma sloupky
      const post = .07 / (b.s - a.s);
      if (span.gate?.postA) strip(0, post, 0, 0, 1.04);
      if (span.gate?.postB) strip(1 - post, 1, 0, 0, 1.04);
      continue;
    }
    // U severního začátku Rašínovy náplavky (Masarykovo nábřeží, z ≈ 1147) vede mezerou mezi
    // koncem holé zdi a novým zábradlím chodník OSM 555781236: dva viditelné litinové sloupky
    // (stejný tvar jako mobiliář, rozestupy ≤ 1,15 m) pustí chodce a zastaví auta.
    if (w === RASIN_WIDTH && span.a.z > 1145 && span.a.z < 1148 && span.a.x > -525 && span.a.x < -510) {
      const ironPost = new THREE.Color(0x262b2d), ironRing = new THREE.Color(0x3a3f42);
      const nLen = Math.hypot(span.a.nx, span.a.nz) || 1, ux = span.a.nx / nLen, uz = span.a.nz / nLen;
      for (const backFromRail of [2.25, 1.15]) {
        const bx = a.x - ux * backFromRail, bz = a.z - uz * backFromRail;
        const by = Math.min(A.y, Math.max(col.groundAt(bx, bz, A.y + 0.5).y, A.y - 0.15));
        const cylRing = (r0: number, r1: number, y0: number, y1: number, c: THREE.Color) => {
          for (let k = 0; k < 6; k++) {
            const a0 = k * Math.PI / 3, a1 = (k + 1) * Math.PI / 3;
            quad([
              [bx + Math.cos(a0) * r0, by + y0, bz + Math.sin(a0) * r0],
              [bx + Math.cos(a1) * r0, by + y0, bz + Math.sin(a1) * r0],
              [bx + Math.cos(a1) * r1, by + y1, bz + Math.sin(a1) * r1],
              [bx + Math.cos(a0) * r1, by + y1, bz + Math.sin(a0) * r1],
            ], c, detail);
          }
        };
        cylRing(0.11, 0.1, -0.05, 0.78, ironPost);
        cylRing(0.115, 0.115, 0.68, 0.73, ironRing);
        cylRing(0.1, 0.01, 0.78, 0.88, ironPost);
        const r = 0.1;
        for (const [ax, az, cx, cz] of [[bx - r, bz - r, bx + r, bz - r], [bx + r, bz - r, bx + r, bz + r], [bx + r, bz + r, bx - r, bz + r], [bx - r, bz + r, bx - r, bz - r]] as const) {
          walls.push({ ax, az, bx: cx, bz: cz, base: by - 0.5, top: by + 0.9, id: -1 });
        }
      }
    }
    const middle = between(span.a, span.b, 0.5);
    const masaryk = w === RASIN_WIDTH && (masarykSidewalk(middle) || masarykBridgeWall(middle));
    const [ra, rb] = [point(0, .2, 0), point(1, .2, 0)];
    // Díl, který by proťal mostní zábradlí, končí u jeho začátku; díly za ním jsou pod nájezdem a zábradlí nemají.
    const rx = rb[0] - ra[0], rz = rb[2] - ra[2];
    const foot = ((PARAPET_END.x - ra[0]) * rx + (PARAPET_END.z - ra[2]) * rz) / (rx * rx + rz * rz || 1);
    const atParapet = masaryk && foot > 0 && foot < 1 && Math.hypot(ra[0] + rx * foot - PARAPET_END.x, ra[2] + rz * foot - PARAPET_END.z) < 0.5;
    const underRamp = masaryk && !!masarykBridgeWall(middle) && middle.z > PARAPET_END.z && middle.z < 1285;
    let end = atParapet ? foot : 1;
    if (masaryk && col.bridges.jiraskuvStairs && Math.hypot(rb[0] - STAIR_RAIL_SPAN.x, rb[2] - STAIR_RAIL_SPAN.z) < .05) {
      const post = Math.floor(b.s / 6) * 6;
      if (post >= a.s) end = Math.min(end, (post + .125 - a.s) / (b.s - a.s));
    }
    if (masaryk) {
      // Svislé čelo končí dlažbou. Vyšší kolize stojí v rovině viditelné mříže.
      const openings = (ax: number, az: number, bx: number, bz: number) =>
        col.bridges.jiraskuvStairs ? stairOpening(ax, az, bx, bz) : [0, 1];
      const addGuard = (offset: number, limit: number, height: number) => {
        const p = point(0, offset, 0), q = point(limit, offset, 0);
        const ranges = openings(p[0], p[2], q[0], q[2]);
        for (let i = 0; i < ranges.length; i += 2) {
          const lo = ranges[i] * limit, hi = ranges[i + 1] * limit;
          if (hi - lo < 1e-6) continue;
          const l = point(lo, offset, 0), r = point(hi, offset, 0);
          walls.push({ ax: l[0], az: l[2], bx: r[0], bz: r[2], base: height ? Math.min(l[1], r[1]) : Math.min(A.base, B.base),
            top: l[1] + height, topB: r[1] + height, slopedGuard: true, id: -1 });
        }
        return ranges;
      };
      addGuard(0, 1, 0);
      const y = A.y + (B.y - A.y) * end, stop = point(end, .2, 0);
      if (!underRamp) {
        // Podesta a její zábrana už uzavírají okraj u napojení na most.
        if (atParapet && openings(ra[0], ra[2], stop[0], stop[2]).length > 2) continue;
        const ranges = addGuard(.2, end, 1.035);
        // U mezery se rozřeže i viditelné zábradlí, dolní pás dlažby pokračuje.
        if (ranges.length > 2) {
          for (let i = 0; i < ranges.length; i += 2) {
            const l = ranges[i] * end, r = ranges[i + 1] * end;
            if (r - l < 1e-6) continue;
            strip(l, r, .97, .97, .065); strip(l, r, .19, .19, .045);
            const post = Math.min((r - l) / 2, .07 / Math.hypot(rx, rz));
            const count = Math.max(1, Math.ceil((r - l) * Math.hypot(rx, rz) / 0.6));
            for (let j = 0; j <= count; j++) {
              const t = l + (r - l - post) * j / count;
              strip(t, t + post, 0, 0, 1.04);
            }
          }
          continue;
        }
      }
      if (atParapet) {
        walls.push({ ax: stop[0], az: stop[2], bx: PARAPET_END.x, bz: PARAPET_END.z, base: y,
          top: y + 1.035, topB: y + 1.035, slopedGuard: true, id: -1 });
        const last: P = [PARAPET_END.x, y, PARAPET_END.z], up = (p: P, h: number): P => [p[0], p[1] + h, p[2]];
        for (const [h, height] of [[.97, .065], [.19, .045]]) quad([up(stop, h), up(last, h), up(last, h + height), up(stop, h + height)], iron, detail);
        const side: P = [last[0] + .07 * rz / (Math.hypot(rx, rz) || 1), y, last[2] - .07 * rx / (Math.hypot(rx, rz) || 1)];
        quad([last, side, up(side, 1.04), up(last, 1.04)], iron, detail);
      }
      if (underRamp) continue;
    } else {
      walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: Math.min(A.base, B.base), top: Math.max(A.y, B.y) + 1.05, id: -1 });
    }
    strip(0, end, .97, .97, .065); strip(0, end, .19, .19, .045);
    // na vnější straně ohybu je zábradlí několikrát delší než díl osy; šířka sloupků patří ke skutečné délce
    const len = Math.hypot(rx, rz), panels = Math.ceil(len * end / 1.6);
    for (let i = 0; i < panels; i++) {
      const t = end * i / panels, u = end * (i + 1) / panels, m = (t + u) / 2;
      strip(t, m, .56, .2, .045); strip(m, u, .2, .56, .045);
      strip(t, m, .56, .94, .045); strip(m, u, .94, .56, .045);
      strip(t, Math.min(u, t + .07 / len), 0, 0, 1.04);
    }
    // Kamenné sloupky rozdělují lehčí kovové výplně.
    for (let s = Math.ceil(a.s / 6) * 6; s < a.s + (b.s - a.s) * end - (atParapet ? .3 : 0); s += 6) {
      const t = (s - a.s) / (b.s - a.s), u = Math.min(1, t + .25 / len);
      quad([point(t, .01, 0), point(u, .01, 0), point(u, .01, 1.07), point(t, .01, 1.07)], cap, detail);
      quad([point(t, .39, 0), point(u, .39, 0), point(u, .39, 1.07), point(t, .39, 1.07)], cap, detail);
      for (const k of [t, u]) quad([point(k, .01, 0), point(k, .39, 0), point(k, .39, 1.07), point(k, .01, 1.07)], cap, detail);
      quad([point(t, .01, 1.07), point(u, .01, 1.07), point(u, .39, 1.07), point(t, .39, 1.07)], cap, detail);
    }
    for (let s = Math.ceil(a.s / 36) * 36; s < b.s; s += 36) {
      const t = (s - a.s) / (b.s - a.s), e = ends(t), [p, q] = e, wide = Math.hypot(q[0] - p[0], q[2] - p[2]);
      // sloup stojí na koruně, ne ve vozovce ani nad šikmou dlažbou
      const [x, y, z] = paved(e, t, Math.max(.57, Math.min(masaryk ? .72 : 1.72, wide - .4)) - .12);
      if (col.bridges.deckAt(x, z) === null) lights.push({ x, y, z, style: LampStyle.Modern, yaw: Math.atan2(a.nx, a.nz) });
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (setts.length) g.userData.quaySetts = setts;
  g.setIndex(idx.concat(detail)); g.computeVertexNormals(); g.computeBoundingBox();
  return { g, coarse: idx.length, walls, lights, cechCover };
}

export class Embankments {
  private stone = stoneTexture();
  private makeMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, map: this.stone });
    // stín pod zaparkovanými auty jako na silnici; dlaždice nábřeží mají souřadnice přímo světové
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vQuayW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQuayW = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vQuayW;');
    };
    applyContactShade(mat, 'vQuayW'); applySnow(mat); applyLampLight(mat, 'deck');
    return mat;
  }
  private base = this.makeMaterial();
  private material = this.base;
  private metres: QuayKit['metres'] | null = null;
  private use(kit: QuayKit | null): void {
    this.material = kit?.mat ?? this.base; this.metres = kit?.metres ?? null;
    // zdi propustí vrhají stín: osvětlená strana oboustranného materiálu by stínila sama sebe
    this.material.shadowSide = THREE.BackSide;
    for (const { mesh } of this.chunks.values()) { this.metres?.(mesh.geometry); mesh.material = this.material; }
    for (const mesh of this.adopted) { this.metres?.(mesh.geometry, 3); mesh.material = this.material; }
  }
  private adopted: THREE.Mesh[] = [];
  /** další kamenná síť se stejnými souřadnicemi (zdi propustí v jezech) */
  adopt(mesh: THREE.Mesh): void { this.adopted.push(mesh); this.metres?.(mesh.geometry, 3); mesh.material = this.material; }
  private chunks = new Map<string, { mesh: THREE.Mesh; coarse: number; cells: Set<number>; paving?: Rect }>();
  private floors = new Map<number, { key: string; tri: Triangle }[]>();
  /** vozovky a koleje načtených dlaždic; na hranici dlaždice ke zdi dosáhne i ulice od sousedů */
  private streets = new Map<string, StreetLines>();
  /** automobilové vozovky načtených dlaždic (bez chodníků, kolejí, mostů a tunelů) pro cheek() */
  private carRoads = new Map<string, Float32Array>();
  private stairs = new Map<string, Float32Array>();
  /** díly, ke kterým dosáhla ulice až později načtené dlaždice */
  private stale = new Set<string>();
  private rebuild: (key: string) => void = () => {};
  private cell(x: number, z: number) { return x * 65536 + z; }
  private addFloor(tri: Triangle, key: string, cells: Set<number>) {
    const x0 = Math.floor(tri[0][0] / 16), x1 = Math.floor(tri[1][0] / 16), x2 = Math.floor(tri[2][0] / 16);
    const z0 = Math.floor(tri[0][2] / 16), z1 = Math.floor(tri[1][2] / 16), z2 = Math.floor(tri[2][2] / 16);
    const minX = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
    const maxX = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
    const minZ = z0 < z1 ? (z0 < z2 ? z0 : z2) : (z1 < z2 ? z1 : z2);
    const maxZ = z0 > z1 ? (z0 > z2 ? z0 : z2) : (z1 > z2 ? z1 : z2);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const cell = this.cell(x, z); cells.add(cell);
      let bucket = this.floors.get(cell);
      if (!bucket) { bucket = []; this.floors.set(cell, bucket); }
      bucket.push({ key, tri });
    }
  }
  readonly group = new THREE.Group();
  readonly life: PromenadeLife;
  constructor(world: WorldStream, scene: THREE.Scene, col: Collision, lamps: StreetLamps, time: GameTime, { tiles, crown, street }: Quays,
    reseatPromenade?: (bounds: Rect) => void) {
    this.life = new PromenadeLife(col, time);
    this.group.name = 'nabrezi';
    scene.add(this.group);
    if (!tiles.size) return;
    const edges = openEdges([...tiles.values()].flat(), s => clearance(s, crown, col.bridges) > DECK_ABOVE);
    // Dolní pás je za maskou řezu pod povrchem původní mřížky terénu.
    col.sunkenCrown = (x, z) => (x > -575 && x < -495 && z > 1147 && z < 1340) || rasinLowerReach(x, z);
    let cechCoverKey: string | undefined;
    col.quayCrownAt = col.crownAt = (x, z, hint) => {
      const bucket = this.floors.get(this.cell(Math.floor(x / 16), Math.floor(z / 16)));
      // V lomu břehu se pásy dlažby překrývají, vidět je i chodí se po nejvyšším.
      let top: number | undefined;
      if (bucket) for (const { tri } of bucket) {
        const y = crownY(tri, x, z); if (y !== undefined && y <= hint + 1.2 && (top === undefined || y > top)) top = y;
      }
      return top;
    };
    ultraMode.register({
      name: 'nábřeží', part: 'water',
      load: () => loadLate(() => import('./ultra/quay')).then((m) => m.loadQuay(() => this.makeMaterial(), this.chunks.values().next().value?.mesh.geometry, scene)),
      apply: (kit) => { if (kit) this.use(kit); },
      remove: () => this.use(null),
      unload: (kit) => { this.use(null); if (kit) { kit.mat.dispose(); kit.release(); } },
    });
    const gates = col.bridges.quayGates ?? [], frames = gateFrames(tiles.values(), gates);
    const around = (key: string) => {
      const c = key.indexOf(','), x = Number(key.slice(0, c)), z = Number(key.slice(c + 1));
      const out: string[] = [];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) out.push(tileKey(x + dx, z + dz));
      return out;
    };
    const build = (key: string, spans: Span[]) => {
      const cells = new Set<number>(), nearKeys = around(key), streets = nearKeys.flatMap((k) => this.streets.get(k) ?? []);
      const cars = nearKeys.map((k) => this.carRoads.get(k)).filter((c): c is Float32Array => !!c);
      const steps = nearKeys.map((k) => this.stairs.get(k)).filter((c): c is Float32Array => !!c);
      const bounds = reseatPromenade && spans.some(({ a, b }) => rasinLowerReach(a.x, a.z) || rasinLowerReach(b.x, b.z))
        ? { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity } : undefined;
      const { g, coarse, walls, lights, cechCover } = makeChunk(spans, gates, frames, col, crown, street, edges, streets, cars, steps, tri => {
        this.addFloor(tri, key, cells);
        if (bounds) for (const [x, , z] of tri) {
          bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
          bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
        }
      });
      if (cechCover) {
        cechCoverKey = key;
        const { minX, minZ, maxX, maxZ } = CECH_COVER_BOX;
        col.quayInfillAt = (x, z, hint) => {
          if (x < minX || x > maxX || z < minZ || z > maxZ) return undefined;
          for (const tri of cechCover) {
            const y = crownY(tri, x, z);
            // Bez nápovědy musí streetAt vrátit bezpečný start i nad maskou vody.
            // Vyšší desku nebo korunu dál vybírá groundAt samostatně.
            if (y !== undefined && (hint === Infinity || Math.abs(y - hint) <= 1.2)) return y;
          }
          return undefined;
        };
      }
      const paving = bounds?.minX === Infinity ? undefined : bounds;
      col.newCrowns.add(key);
      this.metres?.(g);
      const mesh = new THREE.Mesh(g, this.material); mesh.name = 'nabrezi'; mesh.receiveShadow = true; this.group.add(mesh);
      this.chunks.set(key, { mesh, coarse, cells, paving }); col.addSegs('quay:' + key, walls);
      if (lights.length) lamps.addFixed('quay:' + key, lights);
      if (paving) reseatPromenade?.(paving);
    };
    const drop = (key: string) => {
      const c = this.chunks.get(key); if (!c) return;
      if (cechCoverKey === key) { cechCoverKey = undefined; col.quayInfillAt = undefined; }
      for (const cell of c.cells) {
        const rest = this.floors.get(cell)!.filter(f => f.key !== key);
        if (rest.length) this.floors.set(cell, rest); else this.floors.delete(cell);
      }
      this.group.remove(c.mesh); c.mesh.geometry.dispose(); this.chunks.delete(key);
      col.removeTile('quay:' + key); lamps.removeChunk('quay:' + key);
      if (c.paving) reseatPromenade?.(c.paving);
    };
    world.onTileLoaded.push(({ key, data }) => {
      const spans = tiles.get(key), lines = data && streetLines(data), cars = data && carRoadSegs(data.roads);
      if (lines?.length) this.streets.set(key, lines);
      if (cars?.length) this.carRoads.set(key, cars);
      const steps = data && stairSegs(data.roads);
      if (steps?.length) this.stairs.set(key, steps);
      if (spans) { this.stale.delete(key); build(key, spans); this.life.load(key, spans); }
      // hotový soused neznal ulice této dlaždice: přestaví se, jen když k jeho zdi dosáhnou
      const added = [lines, steps].filter((l): l is Float32Array => !!l?.length);
      if (added.length) for (const k of around(key)) {
        if (k !== key && this.chunks.has(k) && tiles.get(k)!.some(({ a, b, width = 0 }) => hasLinesNear(added, a, b, width))) this.stale.add(k);
      }
    });
    // Pozdní obnova roads.bin doplní raisedRoads až po onTileLoaded (přes onTileRoads -> setRaisedRoads).
    col.onRaisedRoads.push((key) => {
      if (this.chunks.has(key)) this.stale.add(key);
      const cars = this.carRoads.get(key);
      if (cars?.length) for (const k of around(key)) {
        if (k !== key && this.chunks.has(k) && tiles.get(k)!.some(({ a, b, width = 0 }) => hasLinesNear([cars], a, b, width))) this.stale.add(k);
      }
    });
    this.rebuild = (key) => { drop(key); build(key, tiles.get(key)!); };
    world.onTileUnloaded.push(({ key }) => {
      this.life.unload(key);
      const had = [this.streets.get(key), this.stairs.get(key)].filter((l): l is Float32Array => !!l?.length);
      this.streets.delete(key);
      this.carRoads.delete(key);
      this.stairs.delete(key);
      this.stale.delete(key);
      drop(key);
      if (had.length) for (const k of around(key)) {
        if (k !== key && this.chunks.has(k) && tiles.get(k)!.some(({ a, b, width = 0 }) => hasLinesNear(had, a, b, width))) this.stale.add(k);
      }
    });
  }
  /** Přestaví nejvýš jeden díl, aby se načtení dlaždice neprotáhlo; vrací, zda bylo co. */
  refresh(): boolean {
    for (const key of this.stale) { this.stale.delete(key); this.rebuild(key); return true; }
    return false;
  }
  update(camera: THREE.Vector3) {
    this.refresh();
    this.life.update();
    this.updateLod(camera);
  }
  updateLod(camera: THREE.Vector3) {
    for (const { mesh, coarse } of this.chunks.values()) {
      const distance = mesh.geometry.boundingBox!.distanceToPoint(camera);
      mesh.visible = distance < 480;
      mesh.geometry.setDrawRange(0, distance < 130 ? Infinity : coarse);
    }
  }
}
