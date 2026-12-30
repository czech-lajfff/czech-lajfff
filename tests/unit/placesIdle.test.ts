import { afterEach, describe, expect, it, vi } from 'vitest';
import { Scene } from 'three';
import { readFileSync } from 'node:fs';
import { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { Interiors } from '../../src/interiors/Interiors';
import { Bridges } from '../../src/world/Bridges';
import { buildingGrid, markArcades, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import type { Buildings } from '../../src/world/Buildings';
import { Collision } from '../../src/world/Collision';
import { packDrawnDoors } from '../../src/world/doorFronts';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

// Skutečná data: dvě dlaždice Starého Města, hráč projde kus cesty, popojde, postojí a skočí k druhé.
const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin')), water = new RiverMask(base.water, readRiver(), base.bbox);
const heightAt = (x: number, z: number) => sampleHeight(dmr, x, z);
const terrain = { water, bbox: base.bbox, data: dmr, heightAt, bankAt: heightAt, streetTop: () => undefined, isWater: (x: number, z: number) => water.isWater(x, z), waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl } as unknown as Terrain;
const passages = base.passages.filter((r) => !r.arc).map((r) => r.p);
// Mosty jen kolem obou dlaždic: stavba mostů celé Prahy trvala v každém průchodu přes sekundu.
const around = (r: { p: ArrayLike<number> }) => Array.from({ length: r.p.length / 2 }, (_, i) => i * 2).some((i) => Math.abs(r.p[i] + 250) < 550 && Math.abs(r.p[i + 1]) < 800);
const nearby = { ...base, bridges: base.bridges.filter(around), bridgeRails: base.bridgeRails.filter(around) };
function loadTile(tx: number, tz: number): LoadedTile {
  const t = decodeTile(data(`world/t_${tx}_${tz}.bin`));
  const placed = t.buildings.map((rec): PlacedBuilding => {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < rec.p.length; i += 2) { const h = heightAt(rec.p[i], rec.p[i + 1]); low = Math.min(low, h); high = Math.max(high, h); }
    return { rec, base: low, top: high + rec.h };
  });
  markShopEdges(placed, t.pois, passages, t.roads);
  markArcades(placed, t.roads);
  return { key: `${tx},${tz}`, rect: { minX: tx * 500, maxX: tx * 500 + 500, minZ: tz * 500, maxZ: tz * 500 + 500 }, data: t, infos: placed, doorFronts: packDrawnDoors(placed, t.pois, buildingGrid(placed).inOther) } as unknown as LoadedTile;
}
const tiles = [loadTile(-1, 0), loadTile(-1, -1)];

type Inner = { processChecks(): void; checks: { x: number; z: number }[]; inReach(c: unknown): boolean; idle: unknown };

let bridges: Bridges | undefined; // po postavení se nemění, oba průchody ji sdílejí

function walk(skip: boolean) {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 0.01)); // stejný počet kroků v obou průchodech
  const collision = new Collision(terrain, bridges ??= new Bridges(nearby, terrain), passages);
  for (const t of tiles) collision.addTile(t.key, t.infos, t.data.roads);
  const world = { tiles: new Map(tiles.map((t) => [t.key, t])), tilesNear: () => tiles, onTileLoaded: [] as ((t: LoadedTile) => void)[], onTileUnloaded: [], manifest: {} };
  const pos = { x: -250, y: 0, z: 250 };
  const ctx = { scene: new Scene(), collision, world, player: { pos, mode: 'foot' } } as unknown as GameCtx;
  const places = new Places(ctx, { custom: new Map() } as unknown as Interiors, { infosNear: () => tiles.flatMap((t) => t.infos) } as unknown as Buildings, world as unknown as WorldStream);
  for (const load of world.onTileLoaded) for (const t of tiles) load(t);
  const inner = places as unknown as Inner;
  let looked = 0;
  const inReach = inner.inReach.bind(places);
  inner.inReach = (c) => { looked++; return inReach(c); };
  places.checkRadius = 60;
  const trace: string[] = [];
  const frame = () => { if (!skip) inner.idle = null; inner.processChecks(); };
  const state = () => trace.push(`${places.pendingDoorChecks} ${inner.checks.length} ${places.doors.map((d) => `${d.x.toFixed(3)},${d.z.toFixed(3)}`).join(';')}`);
  const stay = (frames: number, dx: number, dz: number) => {
    for (let i = 0; i < frames; i++) { pos.x += dx; pos.z += dz; frame(); if (i % 100 === 0) state(); }
    state();
  };
  stay(2500, 0, 0);
  stay(1500, 0.05, 0);
  stay(1500, 0, 0);
  const atRest = looked;
  stay(300, 0, 0);
  const idle = looked - atRest, left = inner.checks.length;
  // v klidu přibude překážka u hráče a zakázka si vyžádá vzdálené dveře: obojí se musí hned ověřit
  collision.addSegs('test', [{ ax: pos.x - 6, az: pos.z - 6, bx: pos.x + 6, bz: pos.z - 6, base: -100, top: 100, id: -1 }]);
  stay(600, 0, 0);
  const far = places.doors.filter((d) => !places.settled(d)).at(-1)!;
  places.verify(far);
  const asked = [far.x, far.z];
  stay(600, 0, 0);
  trace.push(`${asked} ${inner.checks.length}`);
  stay(1000, 0, -0.4); // chůze na sever do další dlaždice
  places.checkRadius = 250; // dověří okolí po chůzi; celé dlaždice stojí přes půl sekundy navíc a shodu nezkouší lépe
  for (let i = 0; places.pendingDoorChecks && i < 200_000; i++) frame();
  state();
  return { trace, idle, left, looked };
}

describe('fronta dveří mimo dosah', () => {
  afterEach(() => vi.restoreAllMocks());
  it('v klidu se neprochází a výsledek je stejný jako při procházení v každém snímku', () => {
    const before = walk(false), after = walk(true);
    expect(after.trace).toEqual(before.trace);
    expect(before.left).toBeGreaterThan(100);
    // při stání aspoň 300 procházení celé fronty méně; zbytek jsou dotazy `pendingDoorChecks` z `state`
    expect(before.idle - after.idle).toBeGreaterThanOrEqual(300 * before.left);
  });
});

it('rezerva počítá s dosahem stejně jako inReach (i záporným)', () => {
  const player = { pos: { x: 0, y: 0, z: 0 }, mode: 'foot' };
  const places = Object.assign(Object.create(Places.prototype) as object, {
    ctx: { player }, checks: [{ x: 100, z: 0 }], idle: null, checkRadius: -10,
  }) as unknown as { nearestCheckTo(last: number): boolean };
  expect(places.nearestCheckTo(0)).toBe(false);
  player.pos.x = 95;
  expect(places.nearestCheckTo(0)).toBe(true);
});
