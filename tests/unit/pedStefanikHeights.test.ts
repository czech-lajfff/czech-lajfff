// Výška chodců u Štefánikova mostu na skutečných datech: po trase ani napříč šířkou nesmí být schod.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { Ped } from '../../src/city/Pedestrians';
import { pedRig } from './support/pedRig';
import { GameTime } from '../../src/core/GameTime';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { decodeBase, decodeTerrain, decodeTile, tileKey } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { isRingTube } from '../../src/roads/ringPortals';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { footingOf } from '../../src/world/footing';
import { isArcade } from '../../src/world/passageRoad';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
import { WorldStream } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

type Tile = Extract<FromWorker, { t: 'tile' }>;
interface Path { pts: ArrayLike<number>; side: number; len: number }
interface Source { road?: { id: number } }

const read = (file: string) => readFileSync('public/data/' + file);

/** Svět kolem místa se skutečným workerem, mosty a nábřežími; chodci bez vykreslení. */
async function walkers(x: number, z: number) {
  const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
  const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const river = readRiver();
  let receive: (tile: Tile) => void;
  const local = {
    onmessage: undefined as unknown as (e: { data: ToWorker }) => void,
    postMessage(m: FromWorker) {
      if (m.t === 'tileError') throw Error(JSON.stringify(m));
      if (m.t === 'tile') receive(m);
    },
  };
  vi.stubGlobal('self', local);
  vi.stubGlobal('fetch', async (url: string) => {
    try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); }
    catch { return new Response(null, { status: 404 }); }
  });
  vi.stubGlobal('window', { addEventListener() {}, setInterval: () => 0 });
  vi.stubGlobal('location', { href: 'http://localhost/' });
  vi.stubGlobal('Worker', class { postMessage(data: ToWorker) { local.onmessage({ data }); } });
  await import('../../src/world/worldWorker');
  const world = new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, river);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
  if (world.canal) terrain.setCanal(world.canal);
  const passages = base.passages.filter((r) => !isRingTube(r.id));
  const collision = new Collision(terrain, new Bridges(base, terrain), passages.map((r) => r.p), passages.map((r) => r.w), passages.map(isArcade));
  world.onRequiredTileLoaded((t) => {
    collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
    collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
    collision.setFooting(t.key, footingOf(t.render?.roads));
    collision.setBanks(t.key, banksOf(t.render?.roads));
  });
  cutQuays(quays, terrain, collision.bridges);
  const lamps = { addFixed() {}, removeChunk() {} } as unknown as StreetLamps;
  const banks = new Embankments(world, new THREE.Scene(), collision, lamps, new GameTime(), quays);
  const want = new Set<string>();
  for (const dx of [-150, 0, 150]) for (const dz of [-150, 0, 150]) want.add(tileKey(Math.floor((x + dx) / 500), Math.floor((z + dz) / 500)));
  const roads = [];
  const stream = world as unknown as { apply(m: Tile): void; applying: unknown[]; applyStep(a: unknown): void };
  for (const [tx, tz] of manifest.list) {
    const key = tileKey(tx, tz);
    if (!want.has(key)) continue;
    const message = await new Promise<Tile>((resolve) => { receive = resolve; local.onmessage({ data: { t: 'tile', tx, tz } }); });
    stream.apply(message);
    while (stream.applying.length) stream.applyStep(stream.applying[0]);
    roads.push({ key, roads: decodeTile(read(`world/t_${tx}_${tz}.bin`)).roads });
  }
  while (banks.refresh()) { /* po načtení sousedních ulic */ }
  const { ctx, peds: rig, inner } = pedRig(x, z);
  Object.assign(ctx, { terrain, collision, world });
  const peds = inner as unknown as {
    addChunk(k: string, r: unknown, a: unknown[]): void;
    build(s: Source): Path[];
    sample(p: Path, s: number): { x: number; z: number };
    groundY(p: Path, x: number, z: number): number;
    sources: { add(k: string, s: Source, ...b: number[]): void };
    peds: Ped[];
    timer: number;
  };
  const sources: Source[] = [], add = peds.sources.add.bind(peds.sources);
  peds.sources.add = (k, s, ...b) => { sources.push(s); add(k, s, ...b); };
  for (const t of roads) peds.addChunk(t.key, t.roads, []);
  return { peds, sources, ctx, rig };
}

it('po trase ani napříč šířkou chůze není u Štefánikova mostu schod', async () => {
  const { peds, sources, ctx, rig } = await walkers(340, -860);
  // na samém východním konci chodníku (x 366,6) je mezi dvěma plochami mostu 0,38 m
  // západněji než x 325 ulici 22897804 ve hře přeruší křižovatka, kterou tu bez silničního grafu nemáme
  for (const [id, side, from, to] of [[856871032, 0, 280, 366], [22897804, 1, 325, 372]]) {
    const paths = sources.filter((s) => s.road?.id === id).flatMap((s) => peds.build(s)).filter((p) => p.side === side);
    let along = 0, across = 0, metres = 0;
    for (const path of paths) {
      let prev: number[] | undefined;
      for (let u = 0; u <= path.len; u += 0.25) {
        const at = peds.sample(path, u), a = peds.sample(path, Math.max(0, u - 0.3)), b = peds.sample(path, Math.min(path.len, u + 0.3));
        if (at.x < from || at.x > to) { prev = undefined; continue; }
        metres += 0.25;
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
        const ys = [-0.75, -0.45, -0.2, 0, 0.2, 0.45, 0.75].map((o) => peds.groundY(path, at.x + nx * o, at.z + nz * o));
        ys.forEach((y, i) => { if (prev) along = Math.max(along, Math.abs(y - prev[i])); if (i) across = Math.max(across, Math.abs(y - ys[i - 1])); });
        prev = ys;
      }
    }
    expect(metres, `${id} metry`).toBeGreaterThan(20);
    expect(along, `${id} po trase`).toBeLessThan(0.35);
    expect(across, `${id} napříč`).toBeLessThan(0.35);
  }

  // Úhyb před hráčem: hráč se drží těsně vedle chodce z jedné a pak z druhé strany, chodec nesmí spadnout přes hranu.
  // Napřed se nechají vzniknout chodci, jeden z nich se pak postaví na zkoušené místo.
  for (let i = 0; i < 300 && !peds.peds.length; i++) rig.update(1 / 15);
  const walker = peds.peds.find((p) => !p.group && p.side !== undefined)!;
  expect(walker, 'žádný chodec').toBeDefined();
  peds.timer = 1e9;
  Object.assign(ctx, { outdoors: true }); Object.assign(ctx.player, { mode: 'foot' });
  for (const [id, side, spot] of [[856871032, 0, 338.17], [22897804, 1, 361.41]]) {
    const paths = sources.filter((s) => s.road?.id === id).flatMap((s) => peds.build(s)).filter((p) => p.side === side);
    let path = paths[0], at = 0, best = Infinity;
    for (const p of paths) for (let u = 0; u <= p.len; u += 0.25) { const d = Math.abs(peds.sample(p, u).x - spot); if (d < best) { best = d; path = p; at = u; } }
    expect(best, `${id} místo`).toBeLessThan(1);
    for (const hand of [-1, 1]) for (const dir of [-1, 1]) {
      const start = peds.sample(path, at), y = peds.groundY(path, start.x, start.z);
      Object.assign(walker, { path, s: at, dir, x: start.x, z: start.z, y, gy: y, lat: 0, latDir: dir, side: 0, pause: 0, group: undefined, hand: undefined, dog: undefined, runner: false,
        travelGoal: undefined, xing: undefined, fall: undefined, coping: undefined, narrow: undefined, push: undefined, latKept: undefined, laneKept: undefined });
      peds.peds.length = 0; peds.peds.push(walker);
      let worst = 0, moved = 0;
      for (let i = 0; i < 90; i++) {
        const a = peds.sample(path, Math.max(0, walker.s - 0.3)), b = peds.sample(path, Math.min(path.len, walker.s + 0.3));
        const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, on = peds.sample(path, walker.s);
        ctx.player.pos.set(walker.x - (b.z - a.z) / l * 0.15 * hand, walker.y, walker.z + (b.x - a.x) / l * 0.15 * hand);
        rig.update(1 / 15);
        moved = Math.max(moved, Math.hypot(walker.x - on.x, walker.z - on.z));
        worst = Math.max(worst, Math.abs(peds.groundY(path, walker.x, walker.z) - y));
      }
      // hráč zůstane 30 s stát na místě: chodec do 5 s zase jde, nespadne a neprojde hráčem
      const label = `${id} strana ${hand} směr ${dir}`;
      let early = 0, walked = 0, near = Infinity, jump = 0, px = walker.x, pz = walker.z, py = peds.groundY(path, px, pz);
      for (let i = 0; i < 450; i++) {
        rig.update(1 / 15);
        const step = Math.hypot(walker.x - px, walker.z - pz);
        walked += step; if (i < 75) early += step; px = walker.x; pz = walker.z;
        near = Math.min(near, Math.hypot(walker.x - ctx.player.pos.x, walker.z - ctx.player.pos.z));
        const h = peds.groundY(path, walker.x, walker.z);
        jump = Math.max(jump, Math.abs(h - py)); py = h;
      }
      expect(jump, `${label} skok`).toBeLessThan(0.5);
      expect(early, `${label} do 5 s`).toBeGreaterThan(0.3);
      expect(walked, `${label} za 30 s`).toBeGreaterThan(3);
      expect(near, `${label} vzdálenost od hráče`).toBeGreaterThan(0.1);
      expect(worst, `${id} strana ${hand} směr ${dir}`).toBeLessThan(0.5);
      expect(moved, `${id} úhyb proběhl`).toBeGreaterThan(0.3);
    }
  }
}, 120_000);
