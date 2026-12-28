import { preparedTest } from '../lib/preparedTest';
import { worldNear } from '../lib/worldNear';
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { outsideRoad } from '../../src/city/rainCover';
import { describe, expect, it } from 'vitest';
import { Places, type Door } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { Interiors } from '../../src/interiors/Interiors';
import { Bridges } from '../../src/world/Bridges';
import { buildingGrid, markArcades, markShopEdges, type PlacedBuilding } from '../../src/world/buildingGeometry';
import type { Buildings } from '../../src/world/Buildings';
import { Collision } from '../../src/world/Collision';
import { DOOR_STEP, packDrawnDoors } from '../../src/world/doorFronts';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin')), water = new RiverMask(base.water, readRiver(), base.bbox);
const heightAt = (x: number, z: number) => sampleHeight(dmr, x, z);
const terrain = { water, bbox: base.bbox, data: dmr, heightAt, bankAt: heightAt, streetTop: () => undefined, isWater: (x: number, z: number) => water.isWater(x, z), waterLevelAt: (x: number, z: number) => water.levelAt(x, z), waterLevelAsl: dmr.waterLevelAsl } as unknown as Terrain;
const passages = base.passages.filter(r => !r.arc).map(r => r.p);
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
/** Staré Město kolem radnice */
const tile = loadTile(-1, 0);

function city(doorFronts: Float32Array | undefined, source = tile, neighbors: LoadedTile[] = [], bridges = new Bridges(base, terrain)) {
  const collision = new Collision(terrain, bridges, passages), t = { ...source, doorFronts };
  collision.addTile(t.key, t.infos, t.data.roads);
  const world = { tiles: new Map([[t.key, t]]), tilesNear: () => [t, ...neighbors], onTileLoaded: [] as ((t: LoadedTile) => void)[], onTileUnloaded: [], manifest: {} };
  const ctx = { scene: new Scene(), collision, world, player: { pos: { x: 0, y: 0, z: 0 }, mode: 'foot' } } as unknown as GameCtx;
  const places = new Places(ctx, { custom: new Map() } as unknown as Interiors, { infosNear: () => t.infos } as unknown as Buildings, world as unknown as WorldStream);
  const moves: [Door | null, Door][] = [];
  places.checkRadius = Infinity;
  places.onDoorMoved.push((from, to) => moves.push([from, to]));
  for (const load of world.onTileLoaded) load(t);
  for (let i = 0; places.pendingDoorChecks && i < 100_000; i++) (places as unknown as { processChecks(): void }).processChecks();
  return { collision, places, moves };
}

/** Dojde se od vstupu aspoň 160 m daleko? Vlastní prohledání s větší mezí než WALK_OUT, aby poznalo i velký dvůr. */
function leaves(collision: Collision, d: { x: number; z: number }, reach = 160, step = 0.25): boolean {
  const seen = new Set(['0,0']), rings: [number, number, number][][] = [[[0, 0, collision.groundAt(d.x, d.z).y]]];
  for (let far = 0; far >= 0;) {
    const cell = rings[far]?.pop();
    if (!cell) { far--; continue; }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = cell[0] + di, j = cell[1] + dj, key = `${i},${j}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const x = d.x + i * step, z = d.z + j * step, g = collision.groundAt(x, z, cell[2] + 0.6);
      if (g.water || Math.abs(g.y - cell[2]) > 0.6 || collision.resolve(x, z, 0.35, g.y).hit) continue;
      const away = Math.hypot(i, j) * step;
      if (away >= reach) return true;
      (rings[Math.floor(away)] ??= []).push([i, j, g.y]);
      far = Math.max(far, Math.floor(away));
    }
  }
  return false;
}

describe('vstupy u nakreslených dveří na datech Starého Města', () => {
  const before = city(undefined), now = city(tile.doorFronts), fronts = tile.doorFronts!;
  const atDoor = (d: Door) => {
    for (let i = 0; i < fronts.length; i += 5) if (Math.hypot(fronts[i + 1] - d.x, fronts[i + 2] - d.z) < DOOR_STEP + 0.01 && tile.data.buildings[fronts[i]].id === d.buildingId) return true;
    return false;
  };

  const moved = now.moves.map(([, to]) => to).filter(atDoor);
  it('žádný vstup nezmizí a posunutý stojí u dveří svého domu, na volném místě a s volným přístupem', () => {
    expect(now.places.doors).toHaveLength(before.places.doors.length);
    expect(moved.length).toBeGreaterThan(150);
    for (const d of moved) {
      const { y } = now.collision.groundAt(d.x, d.z), at = `${d.type} ${d.x.toFixed(1)} ${d.z.toFixed(1)}`;
      expect(now.collision.freeSpot(d.x, d.z, 0.35, 0), at).not.toBeNull();
      expect(Array.from({ length: 16 }, (_, i) => i * Math.PI / 8).some(a => now.collision.rayDistance(d.x, d.z, d.x + Math.cos(a) * 1.2, d.z + Math.sin(a) * 1.2, y + 1) >= 1.18), at).toBe(true);
    }
  });

  it('v Řetězové neposune značku hospody za roh kvůli vzdálenému chodníku', () => {
    const door = now.places.doors.find(d => d.seed === 477236)!;
    expect(door.x).toBeCloseTo(-264.955, 2);
    expect(door.z).toBeCloseTo(228.012, 2);
    expect(now.collision.freeSpot(door.x, door.z, .35, 0)).not.toBeNull();
  });

  it('hotel bez nakresleného vstupu zůstane do 12 m od původní značky', () => {
    const door = now.places.doors.find(d => d.seed === 179862)!;
    const road = tile.data.roads.find(r => r.id === 4340685)!;
    expect(outsideRoad(door, road.p, road.w / 2)).toBe(true);
    expect(Math.hypot(door.x + 274.581, door.z - 232.069)).toBeLessThanOrEqual(12);
    expect(now.collision.freeSpot(door.x, door.z, .35, 0)).not.toBeNull();
  });

  it('restaurace U Radnice má vstup ve své fasádě do ulice, ne ve společné zdi podloubí', () => {
    const old = before.places.doors.find(d => d.buildingId === 27859042 && Math.hypot(d.x + 139.05, d.z - 42.13) < 0.1)!;
    const d = now.places.doors.find(q => q.seed === old.seed && q.type === old.type)!;
    expect([d.x, d.z].map(v => +v.toFixed(1))).toEqual([-142.8, 46.2]);
  });

  // Pro každý vstup prohledáváme okolí samostatně se stejným dosahem i krokem.
  const parts = Array.from({ length: 12 }, (_, i) => i);
  it.each(parts)('dveře do uzavřeného dvora se přeskočí, i když jsou přes dům nejblíž, díl %i', (part) => {
    const doors = moved.filter((_, i) => i % parts.length === part);
    expect(doors.filter(d => !leaves(now.collision, d)).map(d => `${d.buildingId}`)).toEqual([]);
  });

  // Vinohrady a Karlín používají stejné mosty, ale samostatné kolize a dveře.
  const bridges = new Bridges(base, terrain);
  describe('hotel v domě 31556603 zůstane na straně do ulice, ne ve dvoře 400 m², kde se dá odejít 30 m', () => {
    const vinohrady = loadTile(0, 2);
    const hotel = (c: ReturnType<typeof city>) => c.places.doors.find(d => d.lodging?.id === 3617305073)!;
    let original: Door, updated: ReturnType<typeof city>;
    const old = () => original ??= hotel(city(undefined, vinohrady, [], bridges));
    const moved = () => updated ??= city(vinohrady.doorFronts, vinohrady, [], bridges);
    it('hotel má vstup už bez nakreslených dveří', () => {
      expect(old()).toBeDefined();
    });
    it('nový vstup zůstává u původního a mimo dvůr', () => {
      const door = hotel(moved());
      expect(Math.hypot(door.x - 387.9, door.z - 1367.5)).toBeGreaterThan(3);
      expect(Math.hypot(door.x - old().x, door.z - old().z)).toBeLessThan(13);
    });
    it('dvůr je v datech uzavřený', () => {
      expect(leaves(moved().collision, { x: 387.9, z: 1367.5 })).toBe(false);
    });
  });

  /** vstup podniku podle čísla z OSM */
  const byPoi = (c: ReturnType<typeof city>, id: number) => [...(c.places as unknown as { placement: Map<Door, { id: number }> }).placement].find(([, check]) => check.id === id)![0];

  it('restaurace v domě celém ve dvoře má vstup u uličního domu; bez nakreslených dveří zůstane na místě', () => {
    const old = byPoi(before, 10778075499), d = byPoi(now, 10778075499);
    expect(leaves(before.collision, old), 'dvůr je v datech uzavřený').toBe(false);
    expect(leaves(now.collision, d)).toBe(true);
    expect(Math.hypot(d.x - old.x, d.z - old.z)).toBeLessThan(25);
    expect([d.type, d.name, d.buildingId]).toEqual([old.type, old.name, old.buildingId]);
  });

  const karlin = loadTile(1, -1);
  it('podnik ze dvora neobsadí dveře, které patří sousedovi', () => {
    const c = city(karlin.doorFronts, karlin, [], bridges), neighbour = byPoi(c, 3756012053), museum = byPoi(c, 5604764821);
    expect([neighbour.x, neighbour.z].map(v => +v.toFixed(1))).toEqual([949, -284.1]);
    expect(leaves(c.collision, museum)).toBe(true);
  });

  it('cíl kurýra zůstane u dveří, nejvýš 1 m od stěny', () => {
    for (const d of now.moves.map(([, to]) => to).filter(atDoor)) expect(now.collision.freeSpot(d.x, d.z, 0.35, 4), `${d.buildingId}`).toEqual({ x: d.x, z: d.z });
  });

  it('kdo si drží polohu, dostane starý i nový bod a nový je v seznamu dveří', () => {
    for (const [from, to] of now.moves) {
      expect(now.places.doors).not.toContain(from);
      expect(to.tile).toBe(from!.tile);
    }
    expect(now.places.doors).toContain(now.moves.at(-1)![1]);
  });
});

preparedTest('když v Podolí silnice ze sousední dlaždice sahá až k domu, ponechá značku u dveří', 3, function* () {
  const block = loadTile(-1, 6);
  yield;
  const north = loadTile(-1, 5);
  yield;
  // Mosty celé Prahy trvají v CI sekundy, dlaždice potřebuje jen svoje okolí.
  const bridges = new Bridges(worldNear(base, block.rect), terrain);
  yield;
  const { places, collision } = city(block.doorFronts, block, [north], bridges);
  const door = places.doors.find(d => d.poi === 1165898941)!;
  expect(door.x).toBeCloseTo(-122.520, 2);
  expect(door.z).toBeCloseTo(2997.930, 2);
  expect(collision.freeSpot(door.x, door.z, .35, 0)).not.toBeNull();
});

it.each(['volno', 'plot', 'koleje', 'široká ulice'])('před nakreslenými dveřmi hledá jen po normále do 3 m (%s)', obstacle => {
  const roads = [{ t: 'residential', p: [-20, 0, 20, 0], w: obstacle === 'široká ulice' ? 7 : 4 }];
  const rails = obstacle === 'koleje' ? [{ t: 'tram', p: [-20, 2, 20, 2] }] : [];
  const world = { tiles: new Map([['0,0', {}]]), tilesNear: () => [{ data: { roads, rails } }] };
  const collision = { groundAt: () => ({ y: 0 }), blocksExit: () => obstacle === 'plot' };
  const places = Object.assign(Object.create(Places.prototype), {
    ctx: { world, collision }, nearDoors: () => [], approaches: function* () {},
    standsClear: function* () { return true; },
  });
  const at = { x: 0, z: .9, front: { x: 0, z: 0, nx: 0, nz: 1 } };
  const job = places.sidewalk({}, at);
  let step = job.next();
  while (!step.done) step = job.next();
  expect(step.value).toEqual(obstacle === 'volno' ? { x: 0, z: 2 } : at);
});
