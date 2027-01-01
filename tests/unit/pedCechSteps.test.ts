// Chodník u Čechova mostu a nad Štefánikovým mostem: chodec na trase nikde nevyskočí ani nespadne (skok přeruší trasu).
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
async function walkers(points: readonly (readonly [number, number])[]) {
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
  for (const [x, z] of points) for (const dx of [-150, 0, 150]) for (const dz of [-150, 0, 150]) want.add(tileKey(Math.floor((x + dx) / 500), Math.floor((z + dz) / 500)));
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
  const { ctx, peds: rig, inner } = pedRig(points[0][0], points[0][1]);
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

it('chodec na chodnících 28159126 a 4086162 nepřejde přes schod', async () => {
  const { peds, sources } = await walkers([[-430, -660], [345, -880]]);
  for (const [id, lengths] of [[28159126, 300], [4086162, 100]] as const) {
    const inner = peds as unknown as { sameFloor(p: object, x: number, z: number, m: number): number };
    const paths = sources.filter((s) => s.road?.id === id).flatMap((s) => peds.build(s));
    let walked = 0, worst = 0;
    for (const path of paths) for (const dir of [1, -1]) {
      let ped: { path: Path; y: number } | undefined;
      for (let u = dir > 0 ? 0 : path.len; dir > 0 ? u <= path.len : u >= 0; u += dir * 0.1) {
        const at = peds.sample(path, u);
        if (!ped) { ped = { path, y: peds.groundY(path, at.x, at.z) }; continue; }
        const y = inner.sameFloor(ped, at.x, at.z, 0.1);
        worst = Math.max(worst, Math.abs(y - ped.y));
        ped.y = y;
        walked += 0.1;
      }
    }
    expect(walked, `${id} metry tam a zpět`).toBeGreaterThan(lengths);
    expect(worst, `${id} skok`).toBeLessThan(0.35);
  }
}, 240_000);
