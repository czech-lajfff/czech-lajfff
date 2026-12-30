// Síť tras chodců po celém městě: všechny trasy ze zdrojů (po dlaždicích se sousedy) do JSON k porovnání dvou verzí
// (`tools`-like porovnání dělá `tests/dev/walk-network-diff.py`) a doba stavby tras v okolí startu.
// Použití: OUT=soubor.json npx vite-node tests/dev/walk-network.ts
// Na konci 5 minut skutečných chodců na Královské cestě a u E. Beneše (hustota a kdo stojí). SIM_ONLY=1 jen tu část, SEED=n jiné
// losování, WHERE=1 vypíše stojící u E. Beneše. PROBE=1: všude, kde se volá `Pedestrians.reach`, porovná jeho výsledek
// s plnou chůzí po půlmetrech a vypíše rozdíly. Čekané rozdíly jsou jen terasy (chodec stojí na zdi, `reach` ji nepočítá).
import * as THREE from 'three';
import { mulberry32 } from '../../src/core/util';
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
type Path = { pts: number[] | Float32Array; len: number; bridge: boolean; side: number; src: { key: string; road?: { id: number; name?: string }; area?: { name?: string } } };
const inner = peds as unknown as { build(src: unknown): Path[]; sources: { query(x: number, z: number, r: number): { key: string; paths?: Path[] }[] } };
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

const lines: { road: number; side: number; name: string; pts: number[] }[] = [];
let done = 0;
// metry chodníků blíž ose své ulice než w/2 + 0,3 m, tedy ve vozovce (bez mostů a obytných ulic)
let onRoad = 0, sidewalk = 0;
type Way = { t: string; w: number; bridge?: unknown; p: ArrayLike<number> };
function measure(pts: ArrayLike<number>, road: Way): void {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const len = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]), n = Math.ceil(len);
    for (let k = 0; k < n; k++) {
      const x = pts[i] + (pts[i + 2] - pts[i]) * ((k + 0.5) / n), z = pts[i + 1] + (pts[i + 3] - pts[i + 1]) * ((k + 0.5) / n);
      let d = Infinity;
      for (let j = 0; j + 3 < road.p.length; j += 2) {
        const ax = road.p[j], az = road.p[j + 1], ex = road.p[j + 2] - ax, ez = road.p[j + 3] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
      }
      sidewalk += len / n;
      if (d < road.w / 2 + 0.29) onRoad += len / n; // o centimetr pod mezí: přitažený chodník míří přesně na w/2 + 0,3
    }
  }
}
// sonda zkratky v `reach`: rozdíl je místo, kde zkratka pustila chodník dál, než dojde pochod po povrchu
type Probed = {
  reach(path: unknown, cx: number, cz: number, nx: number, nz: number, to: number): number;
  groundY(path: unknown, x: number, z: number): number;
  wallStep(px: number, pz: number, py: number, x: number, z: number, y: number): boolean;
};
const probed = new Map<string, { x: number; z: number; to: number; quick: number; march: number; road: number; name: string }>();
let probes = 0;
if (process.env.PROBE) {
  const target = peds as unknown as Probed, reach = target.reach.bind(peds), seen = new Set<string>();
  target.reach = (path, cx, cz, nx, nz, to) => {
    const quick = reach(path, cx, cz, nx, nz, to), id = `${cx.toFixed(2)} ${cz.toFixed(2)} ${nx.toFixed(3)} ${nz.toFixed(3)}`;
    if (seen.has(id)) return quick;
    seen.add(id); probes++;
    const at = (d: number) => ({ d, x: cx + nx * d, z: cz + nz * d, y: target.groundY(path, cx + nx * d, cz + nz * d) + 0.6 });
    let p = at(0);
    while (p.d < to) {
      const q = at(Math.min(p.d + 0.5, to));
      if (target.wallStep.call(peds, p.x, p.z, p.y, q.x, q.z, q.y)) break;
      p = q;
    }
    if (p.d < quick - 1e-6) {
      const road = (path as { src: { road?: { id: number; name?: string } } }).src.road;
      probed.set(id, { x: +cx.toFixed(1), z: +cz.toFixed(1), to: +to.toFixed(1), quick: +quick.toFixed(1), march: +p.d.toFixed(1), road: road?.id ?? 0, name: road?.name ?? '' });
    }
    return quick;
  };
}
const centres = manifest.list.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
for (const [tx, tz] of process.env.SIM_ONLY ? [] : centres) {
  const key = tileKey(tx, tz);
  for (const k of [...loaded]) if (Number(k.split(',')[0]) < tx - 1) unload(k);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
  while (banks.refresh()) { /* po načtení sousedních ulic */ }
  for (const src of inner.sources.query(tx * 500 + 250, tz * 500 + 250, 250)) {
    if (src.key !== key) continue;
    for (const p of inner.build(src)) if (p.side) {
      const road = (p.src as unknown as { road?: Way }).road;
      if (road && !road.bridge && road.t !== 'living_street') measure(p.pts, road);
    }
    for (const p of inner.build(src)) lines.push({ road: p.src.road?.id ?? 0, side: p.side, name: p.src.road?.name ?? p.src.area?.name ?? '', pts: Array.from(p.pts, (v) => +v.toFixed(2)) });
  }
  if (++done % 50 === 0) console.error(done, lines.length);
}
// stavba tras, které hra staví při startu (zdroje do 200 m), medián z 15 opakování
const starts: Record<string, number> = {};
for (const [name, x, z] of process.env.SIM_ONLY || process.env.PROBE ? [] : [['start', 0, 0], ['Královská cesta', -250, -40], ['nábř. E. Beneše', -430, -690]] as const) {
  for (const k of [...loaded]) unload(k);
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
  while (banks.refresh()) { /* po načtení */ }
  const near = inner.sources.query(x, z, 200), times: number[] = [];
  for (let n = 0; n < 16; n++) {
    for (const src of near) src.paths = undefined;
    const t = performance.now();
    for (const src of near) inner.build(src);
    if (n) times.push(performance.now() - t);
  }
  starts[name] = +times.sort((a, b) => a - b)[7].toFixed(1);
}
if (process.env.PROBE) {
  console.log({ reachCalls: probes, differences: probed.size, places: [...probed.values()] });
  process.exit(0);
}
console.log({ paths: lines.length, sidewalkKm: +(sidewalk / 1000).toFixed(2), onRoadKm: +(onRoad / 1000).toFixed(3), buildMsMedian: starts });
// 5 minut skutečných chodců (poledne, 22 °C): kolik jich je do 150 m a kolik se jich za minutu nepohnulo o víc než 0,5 m
type Walker = { x: number; z: number };
const sim = peds as unknown as { view: { write(): void }; chat: { update(): void }; dogs: { update(): void }; tours: { update(): void }; dress: unknown; update(dt: number): void; peds: Walker[] };
sim.view.write = sim.chat.update = sim.dogs.update = sim.tours.update = () => {};
sim.dress = { temp: 22 };
Object.assign(ctx.player, { swimming: false, skating: false });
for (const [name, x, z] of [['Královská cesta', -250, -40], ['nábř. E. Beneše', -430, -690]] as const) {
  for (const k of [...loaded]) unload(k);
  const tx = Math.floor(x / 500), tz = Math.floor(z / 500);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
  while (banks.refresh()) { /* po načtení */ }
  sim.peds = [];
  if (process.env.SEED) Object.assign(peds, { rnd: mulberry32(+process.env.SEED), lookRnd: mulberry32(+process.env.SEED + 1) });
  ctx.player.pos.set(x, terrain.heightAt(x, z), z);
  ctx.camera.position.set(x, terrain.heightAt(x, z) + 2, z);
  const counts: number[] = [], was = new Map<Walker, [number, number]>();
  let checked = 0, still = 0;
  for (let i = 1; i <= 3000; i++) {
    sim.update(0.1);
    if (i % 100 === 0) counts.push(sim.peds.filter((q) => Math.hypot(q.x - x, q.z - z) < 150).length);
    if (i % 600) continue;
    for (const q of sim.peds) {
      const old = was.get(q);
      if (old) { checked++; if (Math.hypot(q.x - old[0], q.z - old[1]) < 0.5) { still++; if (process.env.WHERE && name.endsWith('Beneše')) { const w = q as Walker & { pause?: number; path?: Path & { side?: number }; group?: unknown; s?: number; cross?: unknown }; console.log('stojí', i / 10, q.x.toFixed(1), q.z.toFixed(1), 'pause', w.pause?.toFixed(1), 'cross', !!w.cross, 'skupina', !!w.group, 's', w.s?.toFixed(1), '/', w.path?.len.toFixed(1), 'strana', w.path?.side, (w.path?.src as { road?: { id: number } })?.road?.id); } } }
      was.set(q, [q.x, q.z]);
    }
  }
  const later = counts.slice(6);
  console.log(`${name}: chodců do 150 m průměr ${(later.reduce((a, b) => a + b, 0) / later.length).toFixed(1)}, bez pohybu za minutu ${still} z ${checked}`);
}
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(lines));
process.exit(0);
