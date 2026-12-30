// Vedou trasy chodníků za zábradlím, zdí, hranou nebo nad vodou? Skutečná třída Pedestrians nad skutečnou kolizí
// s nábřežím, po dlaždicích celé město: po metru se u každé trasy chodníku spojí bod na ose ulice s bodem trasy.
// U pěších cest a smyček po náměstích (bez odsazení od ulice) se hlídá, kde trasa sama prochází zdí nebo zábradlím a kde
// vede nad vodou. Pak se na deseti nejhorších místech od každého druhu 3 minuty simulují chodci a spočítá se, kolik jich
// tam opravdu projde a v jaké výšce. Jen zjištění, nic neopravuje. Použití: npx vite-node tests/dev/walk-behind.ts [-- tx,tz …]; OUT=soubor.json.
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile, tileKey } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { WorldStream } from '../../src/world/WorldStream';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
import { Terrain } from '../../src/world/Terrain';
import { Collision } from '../../src/world/Collision';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { raisedOf, banksOf } from '../../src/world/raisedRoads';
import { footingOf } from '../../src/world/footing';
import { isArcade } from '../../src/world/passageRoad';
import { isRingTube } from '../../src/roads/ringPortals';
import { palackehoPedestrianPaths } from '../../src/world/palackehoWalks';
import { charlesPedestrianPaths } from '../../src/world/charlesTerracePaths';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { GameTime } from '../../src/core/GameTime';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { Pedestrians } from '../../src/city/Pedestrians';
import type { GameCtx } from '../../src/core/ctx';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { quayProfile } from '../../src/world/promenades';
import { projectOnPolyline } from '../../src/city/pedLogic';
import { CrossingIndex } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareTraffic } from '../../src/roads/roadsPrep';
import { crossingStops } from '../../src/roads/signals';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
const quays = fitStartTerrain(grid, base);
levelStreetGround(grid);
const river = readRiver();

// Skutečný worker ve stejném procesu, soubory čte z místní kopie světa.
type Tile = Extract<FromWorker, { t: 'tile' }>;
let receive: (tile: Tile) => void;
const local = {
  onmessage: undefined as unknown as (e: { data: ToWorker }) => void,
  postMessage(m: FromWorker) {
    if (m.t === 'tileError') throw Error(JSON.stringify(m));
    if (m.t === 'tile') receive(m);
  },
};
Object.assign(globalThis, {
  self: local,
  fetch: async (url: string) => {
    try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); }
    catch { return new Response(null, { status: 404 }); }
  },
});
await import('../../src/world/worldWorker');
class LocalWorker {
  postMessage(data: ToWorker) { local.onmessage({ data }); }
}
Object.assign(globalThis, {
  window: { addEventListener() {}, setInterval: () => 0 },
  location: { href: 'http://localhost/' }, Worker: LocalWorker,
});
const world = new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, river);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
if (world.canal) terrain.setCanal(world.canal);
const passages = base.passages.filter(r => !isRingTube(r.id));
const collision = new Collision(terrain, new Bridges(base, terrain), passages.map(r => r.p), passages.map(r => r.w), passages.map(isArcade));
world.onRequiredTileLoaded(t => {
  collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
  collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
  collision.setFooting(t.key, footingOf(t.render?.roads));
  collision.setBanks(t.key, banksOf(t.render?.roads));
});


const lamps = { addFixed() {}, removeChunk() {} } as unknown as StreetLamps;
cutQuays(quays, terrain, collision.bridges);
const banks = new Embankments(world, new THREE.Scene(), collision, lamps, new GameTime(), quays);

const g = new RoadGraph(readRoads('public/data/roads.bin')), prep = prepareTraffic(g.d);
const crossings = new CrossingIndex(g, prep.carDegree, crossingStops(prep), prep.crossingTiles);
const ctx = {
  scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), settings: { drawDistance: 1400 },
  player: { pos: new THREE.Vector3(), vel: new THREE.Vector3(), mode: 'none' }, input: { uiOpen: false },
  terrain, collision, world, transit: { metroStations: [], routes: [] },
  time: { hours: 13, today: { y: 2026, m: 6, d: 16, wd: 2 }, abs: 0 }, wanted: { state: { level: 0 } },
  offerInteraction: () => {}, hud: { notify: () => {} },
} as unknown as GameCtx;
const peds = new Pedestrians(ctx, { prepareLook() {}, prepareCostume: () => false } as unknown as PeopleRenderer);
type Path = { pts: number[] | Float32Array; cum: number[]; len: number; bridge: boolean; side: number; dead: boolean; src: { key: string; area?: { name?: string; k: string }; road?: { id: number; t: string; name?: string; p: ArrayLike<number> } } };
const inner = peds as unknown as {
  walled(p: Path, ax: number, az: number, bx: number, bz: number): boolean;
  groundY(p: Path, x: number, z: number): number; build(src: unknown): Path[]; sample(p: Path, s: number): { x: number; z: number };
  sources: { query(x: number, z: number, r: number): { key: string; road?: unknown; paths?: Path[] }[] };
};
peds.setRoads({ graph: g, crossings, signalTime: () => 0, siren: () => null, cars: () => [], transit: () => [], tracks: () => [] });

const what = (x: number, z: number, ex: number, ez: number, hit: number) => {
  const d = Math.hypot(ex - x, ez - z), px = x + (ex - x) * hit / d, pz = z + (ez - z) * hit / d;
  let best = '?', bd = 0.3;
  for (const sg of (collision as unknown as { segmentsNear(x: number, z: number, r: number, o: unknown[]): import('../../src/world/Collision').Seg[] }).segmentsNear(px, pz, 1, [])) {
    const dx = sg.bx - sg.ax, dz = sg.bz - sg.az, t = Math.max(0, Math.min(1, ((px - sg.ax) * dx + (pz - sg.az) * dz) / (dx * dx + dz * dz || 1)));
    const q = Math.hypot(sg.ax + dx * t - px, sg.az + dz * t - pz);
    if (q < bd) { bd = q; best = (sg.id < 0 ? 'zeď/zábradlí' : 'dům') + ' v' + (sg.top - collision.feetAt(px, pz, terrain.heightAt(px, pz) + 0.5)).toFixed(1); }
  }
  return best;
};

type Bad = { x: number; z: number; ex: number; ez: number; len: number; past: number; key: string; node: number; what: string };
const have = new Set(manifest.list.map(([x, z]) => tileKey(x, z)));
const loaded = new Set<string>();
async function load(tx: number, tz: number) {
  const key = tileKey(tx, tz);
  if (!have.has(key) || loaded.has(key)) return;
  loaded.add(key);
  const message = await new Promise<Tile>((resolve) => { receive = resolve; local.onmessage({ data: { t: 'tile', tx, tz } }); });
  world['apply'](message);
  while (world['applying'].length) world['applyStep'](world['applying'][0]);
  const data = decodeTile(read(`world/t_${tx}_${tz}.bin`));
  peds.addChunk(key, palackehoPedestrianPaths(key, charlesPedestrianPaths(key, data.roads, collision.bridges.kampaStairs)), data.areas);
}
function unload(key: string) {
  const t = world.tiles.get(key);
  loaded.delete(key);
  peds.removeChunk(key);
  if (t) { for (const fn of world.onTileUnloaded) fn(t); world.tiles.delete(key); }
  collision.removeTile(key);
}

const only = process.argv.slice(2).filter((a) => /^-?\d+,-?\d+$/.test(a));
const centres = manifest.list.filter(([x, z]) => !only.length || only.includes(tileKey(x, z))).slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
type Kind = 'stěna' | 'voda' | 'hrana' | 'cesta zdí' | 'cesta nad vodou' | 'za hranou nábřeží';
type Run = { kind: Kind; metres: number; past: number; drop: number; x: number; z: number; ax: number; az: number; y: number; axisY: number; key: string; road: number; name: string; what: string; pts: number[] };
const runs: Run[] = [];
// O kolik metrů leží bod na straně řeky od zábradlí nábřežní zdi (čára, na které nábřeží staví zábradlí); 0 = na břehu.
const spans = [...quays.tiles.values()].flat().map(({ a, b, width = 0 }) => {
  const f = quayProfile(a, width).front, g = quayProfile(b, width).front;
  return { ax: a.x + a.nx * f, az: a.z + a.nz * f, bx: b.x + b.nx * g, bz: b.z + b.nz * g, nx: a.nx, nz: a.nz };
});
const beyond = (x: number, z: number) => {
  let best = Infinity, out = 0, cx = 0, cz = 0;
  for (const e of spans) {
    const dx = e.bx - e.ax, dz = e.bz - e.az, t = ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz || 1);
    if (t < 0 || t > 1) continue;
    const ox = x - e.ax - dx * t, oz = z - e.az - dz * t, d = Math.hypot(ox, oz);
    // normála úseku míří k ulici, takže řeka je na záporné straně
    if (d < best) { best = d; out = ox * e.nx + oz * e.nz < 0 ? d : 0; cx = e.ax + dx * t + e.nx * 0.6; cz = e.az + dz * t + e.nz * 0.6; }
  }
  return best < 6 && out > 0.15 ? { past: out, crown: collision.feetAt(cx, cz, terrain.heightAt(cx, cz) + 0.5) } : null;
};
const quayRuns: Run[] = [];
function quayWalk(p: Path, key: string) {
  let run: Run | null = null;
  for (let s = 0.5; s < p.len; s += 1) {
    const q = inner.sample(p, s), edge = beyond(q.x, q.z);
    if (!edge || collision.bridges.deckAt(q.x, q.z) !== null) { run = null; continue; }
    const y = inner.groundY(p, q.x, q.z), road = p.src.road, past = edge.past;
    // o patro níž je to náplavka; za zábradlím je ten, kdo jde skoro v úrovni ulice nad ním
    if (y < edge.crown - 1.5) { run = null; continue; }
    if (!run) quayRuns.push(run = { kind: 'za hranou nábřeží', metres: 0, past: 0, drop: 0, x: q.x, z: q.z, ax: q.x, az: q.z, y, axisY: edge.crown, key, road: road?.id ?? 0, name: road?.name ?? road?.t ?? p.src.area?.name ?? p.src.area?.k ?? '?', what: p.side ? 'chodník' : road ? road.t : 'plocha', pts: [] });
    run.metres++;
    run.pts.push(q.x, q.z);
    if (past > run.past) Object.assign(run, { past, x: q.x, z: q.z, y, axisY: edge.crown });
  }
}
let paths = 0, metres = 0, done = 0;
const seen = new Set<string>();
for (const [tx, tz] of centres) {
  const key = tileKey(tx, tz);
  for (const k of [...loaded]) if (Number(k.split(',')[0]) < tx - 1) unload(k);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
  while (banks.refresh()) { /* po načtení sousedních ulic */ }
  for (const src of inner.sources.query(tx * 500 + 250, tz * 500 + 250, 250)) {
    // jen zdroje této dlaždice: mají načtené všechny sousedy, takže i jejich zdi
    if (src.key !== key) continue;
    for (const p of inner.build(src)) {
      if (p.bridge) continue;
      const quayTag = `q:${key}:${p.pts[0]},${p.pts[1]},${p.len.toFixed(1)}`;
      if (!seen.has(quayTag)) { seen.add(quayTag); quayWalk(p, key); }
      const road = p.src.road;
      if (!p.side) {
        // pěší cesta nebo smyčka po ploše: trasa sama zdí nebo nad vodou
        const tag = `${key}:0:${p.pts[0]},${p.pts[1]},${p.len.toFixed(1)}`;
        if (seen.has(tag)) continue;
        seen.add(tag);
        paths++;
        let run: Run | null = null, prev = inner.sample(p, 0);
        for (let s = 0.5; s < p.len; s += 0.5) {
          metres += 0.5;
          const q = inner.sample(p, s), through = inner.walled(p, prev.x, prev.z, q.x, q.z);
          const kind: Kind | null = through ? 'cesta zdí' : terrain.isWater(q.x, q.z) && collision.bridges.deckAt(q.x, q.z) === null ? 'cesta nad vodou' : null;
          const y = inner.groundY(p, q.x, q.z);
          if (!kind) { run = null; prev = q; continue; }
          let w = '';
          if (through) {
            const len = Math.hypot(q.x - prev.x, q.z - prev.z), hit = collision.rayDistance(prev.x, prev.z, q.x, q.z, inner.groundY(p, prev.x, prev.z) + 0.6, true, y + 0.6);
            w = what(prev.x, prev.z, q.x, q.z, Math.min(hit, len));
          }
          if (!run || run.kind !== kind) runs.push(run = { kind, metres: 0, past: 0, drop: 0, x: q.x, z: q.z, ax: prev.x, az: prev.z, y, axisY: y, key, road: road?.id ?? 0, name: road?.name ?? road?.t ?? p.src.area?.name ?? p.src.area?.k ?? '?', what: w, pts: [] });
          run.metres += 0.5;
          run.pts.push(q.x, q.z);
          prev = q;
        }
        continue;
      }
      if (!road) continue;
      const id = `${key}:${road.id}:${p.side}:${p.pts[0]},${p.pts[1]}`;
      if (seen.has(id)) continue;
      seen.add(id);
      paths++;
      const axis = Array.from(road.p), cum = [0];
      for (let i = 2; i < axis.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(axis[i] - axis[i - 2], axis[i + 1] - axis[i - 1]));
      let run: Run | null = null;
      for (let s = 0.5; s < p.len; s += 1) {
        metres++;
        const q = inner.sample(p, s), pr = projectOnPolyline(axis, cum, q.x, q.z), a = inner.sample({ pts: axis, cum } as unknown as Path, pr.s);
        const d = Math.hypot(q.x - a.x, q.z - a.z), y = inner.groundY(p, q.x, q.z), axisY = inner.groundY(p, a.x, a.z);
        const hit = d > 0.05 ? collision.rayDistance(a.x, a.z, q.x, q.z, axisY + 0.6, true, y + 0.6) : d;
        const kind: Kind | null = hit < d - 0.01 ? 'stěna' : terrain.isWater(q.x, q.z) && !collision.bridges.deckAt(q.x, q.z) ? 'voda' : axisY - y > 1.2 ? 'hrana' : null;
        if (!kind) { run = null; continue; }
        const past = kind === 'stěna' ? d - hit : d, drop = axisY - y;
        if (!run || run.kind !== kind) runs.push(run = { kind, metres: 0, past: 0, drop: 0, x: q.x, z: q.z, ax: a.x, az: a.z, y, axisY, key, road: road.id, name: road.name ?? road.t, what: kind === 'stěna' ? what(a.x, a.z, q.x, q.z, hit) : '', pts: [] });
        run.metres++;
        run.pts.push(q.x, q.z);
        if (past > run.past) Object.assign(run, { past, drop, x: q.x, z: q.z, ax: a.x, az: a.z, y, axisY, what: kind === 'stěna' ? what(a.x, a.z, q.x, q.z, hit) : '' });
      }
    }
  }
  if (++done % 25 === 0) console.error(done, key, paths, runs.length);
}
runs.push(...quayRuns);
const sum = (list: Run[]) => ({ useky: list.length, metry: list.reduce((n, r) => n + r.metres, 0), aspon3m: list.filter((r) => r.metres >= 3).length });
const groups: Record<string, Run[]> = {};
for (const r of runs) (groups[r.kind === 'za hranou nábřeží' ? r.kind : r.kind.startsWith('cesta') ? (r.kind === 'cesta nad vodou' ? r.kind : r.what.startsWith('dům') ? 'cesta stěnou domu' : 'cesta zdí nebo zábradlím') : r.kind === 'stěna' ? (r.what.startsWith('dům') ? 'za stěnou domu' : 'za zdí nebo zábradlím') : r.kind === 'voda' ? 'nad vodou' : 'pod hranou'] ??= []).push(r);
console.log({ tiles: done, paths, metres, ...Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, sum(v)])) });
for (const [name, list] of Object.entries(groups)) {
  console.log(`-- ${name}: nejdelší`);
  for (const r of list.sort((a, b) => b.metres - a.metres).slice(0, 10))
    console.log(`${r.key} ${r.name} (${r.road}): ${r.metres} m, (${r.x.toFixed(1)}; ${r.z.toFixed(1)}), ${r.past.toFixed(1)} m za, ${r.kind === 'za hranou nábřeží' ? 'koruna u zábradlí ' + r.axisY.toFixed(1) + ', ' : ''}chodec y ${r.y.toFixed(1)}, ulice y ${r.axisY.toFixed(1)} ${r.what}`);
}
// Chodí tam opravdu? Na deseti nejdelších místech každého druhu 3 minuty skutečných chodců (poledne, 22 °C).
Object.assign(ctx, { time: { hours: 13, today: { y: 2026, m: 6, d: 16, wd: 2 }, abs: 0 } });
Object.assign(ctx.player, { swimming: false, skating: false });
const sim = peds as unknown as { view: { write(): void }; chat: { update(): void }; dogs: { update(): void }; tours: { update(): void }; dress: unknown; update(dt: number): void; peds: unknown[] };
sim.view.write = sim.chat.update = sim.dogs.update = sim.tours.update = () => {};
sim.dress = { temp: 22 };
for (const [name, list] of Object.entries(groups)) {
  let visited = 0, people = 0;
  const top = list.sort((a, b) => b.metres - a.metres).slice(0, 10), rows: string[] = [];
  for (const r of top) {
    const tx = Math.floor(r.x / 500), tz = Math.floor(r.z / 500);
    for (const k of [...loaded]) unload(k);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
    while (banks.refresh()) { /* po načtení */ }
    sim.peds = [];
    ctx.player.pos.set(r.x, r.y, r.z + 30);
    ctx.camera.position.set(r.x, r.y + 2, r.z + 30);
    const there = new Map<unknown, number>();
    for (let i = 0; i < 1800; i++) {
      sim.update(0.1);
      for (const q of sim.peds as { x: number; y: number; z: number }[]) for (let j = 0; j < r.pts.length; j += 2)
        if (Math.abs(q.x - r.pts[j]) < 0.8 && Math.abs(q.z - r.pts[j + 1]) < 0.8) { there.set(q, q.y); break; }
    }
    const ys = [...there.values()];
    if (ys.length) visited++;
    people += ys.length;
    rows.push(`${r.key} ${r.name}: ${ys.length} chodců za 3 min${ys.length ? `, y ${Math.min(...ys).toFixed(1)} až ${Math.max(...ys).toFixed(1)}` : ''} (trasa y ${r.y.toFixed(1)}, ulice ${r.axisY.toFixed(1)})`);
  }
  console.log(`-- ${name}: chodci na ${visited} z ${top.length} míst, celkem ${people}`);
  for (const row of rows) console.log(row);
}
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(runs));
process.exit(0);
