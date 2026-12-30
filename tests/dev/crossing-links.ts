// Chodí chodci přes zeď nebo zábradlí, když jdou přes přechod? Skutečná třída Pedestrians nad skutečnou kolizí s nábřežím,
// po dlaždicích celé město: pro každou trasu u přechodu se zavolá `startCrossing` (jeden chodec i dvojice, všechny čtyři
// pruhy), pak `stepCrossing` až na druhou stranu a každý skutečný posun chodce se zkontroluje paprskem.
// Bez kolejí MHD (řezy chodníků podél tratí), bez mobiliáře a stromů.
// Použití: npx vite-node tests/dev/crossing-links.ts [-- tx,tz …] (celé město asi 2 min); OUT=soubor.json uloží všechny nálezy.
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
import { pedHazardMemory } from '../../src/city/PedHazards';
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
type Path = { pts: number[] | Float32Array; cum: number[] | Float32Array; bridge: boolean; dead: boolean; src: { key: string }; xs: { c: import('../../src/roads/crossings').Crossing; k: 0 | 1; s: number }[] };
type Walker = Record<string, unknown> & { x: number; z: number; xing: { pts: number[]; c: unknown; walking: boolean; lane: number; way: number } | null };
const inner = peds as unknown as {
  groundY(p: Path, x: number, z: number): number; build(src: unknown): Path[]; sample(p: Path, s: number): { x: number; z: number };
  sources: { query(x: number, z: number, r: number): { key: string; paths?: Path[] }[] };
  startCrossing(p: Walker, xl: Path['xs'][number]): boolean; peds: unknown[];
  stepCrossing(p: Walker, dt: number, vehicle: null, service: null): void; mayEnter(): boolean;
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
const LANES = [0.36, 1.08, -0.36, -1.08];
/** Volání `startCrossing` jako ve hře; `taken` = kolik pruhů už někdo obsadil. Vrací lomené čáry členů, které vedou překážkou. */
function start(p: Path, xl: Path['xs'][number], size: number, taken: number): { walks: number; bad: Omit<Bad, 'key' | 'node'>[]; ms: number } {
  const at = inner.sample(p, xl.s), y = inner.groundY(p, at.x, at.z), way = xl.k === 0 ? 1 : -1;
  const members: Walker[] = Array.from({ length: size }, (_, i) => ({
    path: p, s: xl.s, dir: 1, x: at.x, y, z: at.z, h: 0, vx: 0, vz: 0, state: 0, speed: 1.3, xing: null, group: null, kind: 'adult', seed: 1000 + i, missionHold: false, hazard: pedHazardMemory(),
  }));
  if (size > 1) { const group = { members }; for (const m of members) m.group = group; }
  inner.peds = LANES.slice(0, taken).map((lane) => ({ x: 1e6, z: 1e6, y: 0, xing: { c: xl.c, walking: true, lane: lane * way, way } }));
  const t = performance.now(), ok = inner.startCrossing(members[0], xl), ms = performance.now() - t;
  inner.peds = []; // náhradní chodci nesmějí přežít do odebrání dlaždice
  const found: Omit<Bad, 'key' | 'node'>[] = [];
  // celý pohyb skutečným `stepCrossing` až na druhou stranu; vstup se povolí hned, po 0,8 s, nebo po 2,4 s
  if (ok) {
    const delay = [0, 8, 24][variant++ % 3], walked = new Set<Walker>(), hit = new Set<Walker>();
    for (let step = 0; step < 900 && members.some((m) => m.xing); step++) {
      inner.mayEnter = () => step >= delay;
      for (const m of members) {
        if (!m.xing) continue;
        const ax = m.x, az = m.z, t0 = performance.now();
        inner.stepCrossing(m, 0.1, null, null);
        stepMs = Math.max(stepMs, performance.now() - t0);
        if (m.xing?.walking) walked.add(m);
        const bx = m.x, bz = m.z, len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05 || hit.has(m)) continue;
        const ya = inner.groundY(p, ax, az) + 0.6, yb = inner.groundY(p, bx, bz) + 0.6, d = collision.rayDistance(ax, az, bx, bz, ya, true, yb);
        if (d >= len - 0.01) continue;
        hit.add(m);
        found.push({ x: ax, z: az, ex: bx, ez: bz, len, past: len - d, what: what(ax, az, bx, bz, d) });
      }
    }
    never += members.filter((m) => !walked.has(m)).length;
    stuck += members.filter((m) => m.xing).length;
    (xl.c as unknown as { peds?: unknown[] }).peds?.splice(0);
  }
  return { walks: ok ? members.length : 0, bad: found, ms };
}

const times: number[] = [];
let never = 0, stuck = 0, variant = 0, stepMs = 0; // nevykročil nikdy / po 90 s ještě na přechodu
let slowest = { ms: 0, again: 0 };
const bad: Bad[] = [];
let tries = 0, starts = 0, walks = 0, blockedWalks = 0, crossingsSeen = 0, usable = 0, done = 0;
for (const [tx, tz] of centres) {
  const key = tileKey(tx, tz);
  crossings.ensureTile(key);
  const near = crossings.near(tx * 500 + 250, tz * 500 + 250, 360, []).filter((c) => c.tile === key);
  if (!near.length) { crossings.unloadTile(key); continue; }
  for (const k of [...loaded]) if (Number(k.split(',')[0]) < tx - 1) unload(k);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) await load(tx + a, tz + b);
  while (banks.refresh()) { /* po načtení sousedních ulic */ }
  // trasy jako ve hře: stavějí se jednou a zůstávají v `segs`, odkud je hledá `linkAt`
  const paths = new Set<Path>();
  for (const src of inner.sources.query(tx * 500 + 250, tz * 500 + 250, 300)) {
    if (!src.paths) inner.build(src);
    for (const p of src.paths!) paths.add(p);
  }
  const worst = new Map<number, Bad>(), ok = new Set<number>(), seen = new Set<number>();
  for (const p of paths) for (const xl of p.xs) {
    if (xl.c.tile !== key) continue;
    seen.add(xl.c.id);
    for (const size of [1, 2]) for (let taken = 0; taken < (size > 1 ? 2 : 4); taken++) {
      const r = start(p, xl, size, taken);
      tries++; times.push(r.ms);
      if (r.ms > slowest.ms) {
        let again = Infinity;
        for (let n = 0; n < 30; n++) again = Math.min(again, start(p, xl, size, taken).ms);
        if (again > slowest.again) slowest = { ms: r.ms, again };
      }
      if (!r.walks) continue;
      starts++; walks += r.walks; blockedWalks += r.bad.length; ok.add(xl.c.id);
      for (const b of r.bad) if (!(worst.get(xl.c.id)?.past! >= b.past)) worst.set(xl.c.id, { ...b, key, node: xl.c.node });
    }
  }
  bad.push(...worst.values());
  crossingsSeen += seen.size; usable += ok.size;
  crossings.unloadTile(key);
  if (++done % 25 === 0) console.error(done, key, tries, bad.length);
}
times.sort((a, b) => a - b);
const at = (f: number) => +times[Math.min(times.length - 1, Math.floor(f * times.length))].toFixed(3);
console.log({ tiles: done, crossingsAtPaths: crossingsSeen, usableCrossings: usable, tries, starts, walks, blockedWalks, blockedCrossings: bad.length, neverEntered: never, stillOnCrossing: stuck, stepCrossingMaxMs: +stepMs.toFixed(3),
  startCrossingMs: { p50: at(0.5), p99: at(0.99), p999: at(0.999), max: at(1), slowestRepeated: +slowest.again.toFixed(3) } });
for (const b of bad.sort((a, b) => b.past - a.past).slice(0, 10))
  console.log(`dlaždice ${b.key} uzel ${b.node}: (${b.x.toFixed(1)}; ${b.z.toFixed(1)}) → (${b.ex.toFixed(1)}; ${b.ez.toFixed(1)}), za překážkou ${b.past.toFixed(1)} m (${b.what})`);
if (process.env.OUT) (await import('node:fs')).writeFileSync(process.env.OUT, JSON.stringify(bad));
if (only.length) for (const b of bad) console.log(JSON.stringify(b));
process.exit(0);
