import { trojaGround } from '../../src/roads/trojaGround';
import { RoadIndex } from '../../src/roads/workerRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { KIND } from '../../src/roads/roadGeometry';
// Trojský most: jižní konec OSM 173751818 navazuje na ulici Pod Lisem bez schodu (#1757).
import { readFileSync } from 'node:fs';
import { Object3D, Vector3, type Mesh } from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { Polyline } from '../../src/core/util';
import type { TransitData } from '../../src/data/types';
import { Transit } from '../../src/transit/Transit';
import { TramOverhead } from '../../src/transit/tramOverhead';
import { TRAM_SEATS } from '../../src/transit/tramSeat';
import { tramTrack } from '../../src/transit/tramTrack';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { trojaStreetRails } from '../../src/world/trojaApproach';
import { RoadMeshes } from '../../src/roads/RoadMeshes';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';
import { describe, expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { canalOf, exactCanal, raiseBanks } from '../../src/world/canal';
import { Collision } from '../../src/world/Collision';
import { cutQuays } from '../../src/world/embankment';
import { waterLevelOf } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { Terrain, buildClipmapGeometry } from '../../src/world/Terrain';
import { stefanikClipmap, stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';
import { sinkWeirHumps, weirWalls } from '../../src/world/weirWalls';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrainData = decodeTerrain(read('terrain.bin'));
const canal = canalOf(base.water);
if (canal) raiseBanks(terrainData, canal, base.water);
const levels = new Map(base.water.map((area) => [area, waterLevelOf(area, terrainData, false)]));
const river = new RiverMask(base.water, readRiver(), base.bbox, base.water.filter((area) => levels.get(area) === 0));
if (canal) exactCanal(canal, river);
sinkWeirHumps(terrainData, river, weirWalls(base.water, river));
const quays = fitStartTerrain(terrainData, base);
const terrain = new Terrain(terrainData, base.bbox, river, 1);
if (canal) terrain.setCanal(canal);
const bridges = new Bridges(base, terrain);
cutQuays(quays, terrain, bridges);
const collision = new Collision(terrain, bridges, []);

const tile = decodeTile(read('world/t_2_-6.bin'));
const road = tile.roads.find((r: { id: number }) => r.id === 173751819);
const cycle = tile.roads.find((r: { id: number }) => r.id === 262281984);

function maxStep(p: ArrayLike<number>, step = 1): number {
  let prev: number | null = null, worst = 0;
  const sample = (x: number, z: number) => {
    const y = collision.groundAt(x, z).y;
    if (prev !== null) worst = Math.max(worst, Math.abs(y - prev));
    prev = y;
  };
  sample(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) sample(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
  }
  return worst;
}

describe('Trojský most, jižní konec', () => {
  it('z mostovky sjede na ulici Pod Lisem bez schodu přes 0,65 m', () => {
    expect(road, 'v dlaždici 2,-6 chybí OSM 173751819').toBeTruthy();
    expect(maxStep(road!.p)).toBeLessThanOrEqual(0.65);
  });

  it('cyklostezka z jižního konce sjede na břeh bez schodu přes 0,65 m', () => {
    expect(cycle, 'v dlaždici 2,-6 chybí OSM 262281984').toBeTruthy();
    expect(maxStep(cycle!.p)).toBeLessThanOrEqual(0.65);
  });

  it('uprostřed drží desku nad hladinou zdrže Troja', () => {
    const deck = bridges.deckAt(1060, -2780);
    expect(deck).not.toBeNull();
    expect(deck!).toBeGreaterThan(terrain.waterLevelAt(1060, -2780) + 6.5);
  });
});

it('severní sjezd směrem do Troje se za posledním dílem nevrací na výšku předchozího', () => {
  const { p } = base.bridges.find(r => r.id === 173751818)!;
  const x = p.at(-2)!, z = p.at(-1)!;
  const dx = x - p[0], dz = z - p[1], length = Math.hypot(dx, dz);
  // Oba jízdní pruhy i osa, od posledního zlomu až čtyři metry za konec.
  for (const u of [-2, 0, 2]) {
    const at = (s: number) => [x + (s * dx + u * dz) / length, z + (s * dz - u * dx) / length];
    expect(maxStep([...at(-4), ...at(4)], 0.1)).toBeLessThan(0.08);
  }
});

it('na obou březích dobíhají oba jízdní pásy do terénu po celé šířce', () => {
  const decks = bridges.named.filter(r => r.name === 'Trojský most');
  expect(decks).toHaveLength(2);
  for (const { pts, heights } of decks) for (const i of [0, heights.length - 1]) {
    const j = i === 0 ? 1 : i - 1;
    const x = pts[2 * i], z = pts[2 * i + 1], dx = x - pts[2 * j], dz = z - pts[2 * j + 1];
    const length = Math.hypot(dx, dz);
    for (const u of [-4, -2, 0, 2, 4]) {
      const at = (s: number) => [x + (s * dx + u * dz) / length, z + (s * dz - u * dx) / length] as const;
      const end = at(7.49);
      expect(Math.abs(bridges.deckAt(...end)! - terrain.heightAt(...end))).toBeLessThan(0.06);
      expect(maxStep([...at(2), ...at(8)], 0.1)).toBeLessThan(0.08);
    }
  }
});

vi.mock('../../src/roads/laneSymbols', () => ({ laneSymbols: () => ({ dispose() {} }) }));

it('čtyři nájezdy sdílejí dávky ulic i po návratu dlaždice a jiné dlaždice se nemění', () => {
  const bands = bridges.roadBands.get('2,-6')!;
  expect(bands.map(b => b.quad).sort()).toEqual([0, 0, 2, 2]);
  const geo = bands[0].geo;
  const roads = [geo, geo, geo, geo];
  const loaded = (key: string) => ({ key, data: { roads: [], areas: [] }, render: { roads } } as unknown as LoadedTile);
  const local = loaded('2,-6');
  // Silnice už dorazily před vytvořením mostu. Další příjezdy obslouží posluchače.
  const world = { onTileLoaded: [], onTileUnloaded: [], onTileRoads: [],
    forEachTile: (visit: (t: LoadedTile) => void) => visit(local) } as unknown as WorldStream;
  const meshes = new RoadMeshes(world, undefined, bridges.roadBands);
  const check = () => {
    expect(meshes.stats).toEqual({ meshes: 4, triangles: 64 });
    expect(meshes.group.children.map(m => (m as Mesh).geometry.index!.count)).toEqual([72, 24, 72, 24]);
    expect(meshes.group.children.every(m => (m as Mesh).material === meshes.material)).toBe(true);
  };
  check();
  world.onTileUnloaded.forEach(fn => fn(local));
  expect(meshes.stats.meshes).toBe(0);
  for (const key of ['1,-6', '2,-5', '3,-6']) {
    const other = loaded(key);
    world.onTileLoaded.forEach(fn => fn(other));
    for (const m of meshes.group.children as Mesh[]) {
      expect(m.geometry.index!.array).toBe(geo.index);
      expect(m.geometry.getAttribute('position').array).toBe(geo.position);
    }
    world.onTileUnloaded.forEach(fn => fn(other));
  }
  world.onTileLoaded.forEach(fn => fn(local));
  check();
  world.onTileRoads.forEach(fn => fn(local, roads));
  check();
  world.onTileUnloaded.forEach(fn => fn(local));
  meshes.material.dispose();
});

function tramScene(rails = tile.rails) {
  const local = { key: '2,-6', tx: 2, tz: -6, data: { rails } } as LoadedTile;
  const ctx = { terrain, collision, camera: { position: new Vector3() }, world: {
    onTileLoaded: [], onTileUnloaded: [], forEachTile: (visit: (t: LoadedTile) => void) => visit(local), tilesNear: () => [local],
  } } as unknown as GameCtx;
  const overhead = new TramOverhead(ctx);
  return { ctx, overhead, transit: Object.assign(Object.create(Transit.prototype), { ctx, overhead }) as Transit };
}

it('mimo čtyři přípojné koleje zůstává každý bod troleje na původní tětivě', () => {
  expect(trojaStreetRails.size).toBe(4);
  const rest = tile.rails.filter((r: { id: number; t: string }) => r.t === 'tram' && !trojaStreetRails.has(r.id));
  const { overhead } = tramScene(rest);
  const points = overhead['tiles'].get('2,-6')!.flatMap(w => [w.a, w.b]);
  let k = 0;
  for (const { p, bridge } of rest) for (let i = 2; i < p.length; i += 2) {
    const x = p[i - 2], z = p[i - 1], dx = p[i] - x, dz = p[i + 1] - z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 10);
    for (let j = 0; j < steps; j++) for (const at of [j, j + 1]) {
      const px = x + dx * at / steps, pz = z + dz * at / steps;
      const y = bridge ? collision.groundAt(px, pz).y : collision.standAt(px, pz);
      expect(points[k++]).toEqual([px, y + contactHeight(px, pz), pz]);
    }
  }
  expect(k).toBeGreaterThan(0);
  expect(k).toBe(points.length);
});

it('linky 17 a 93 v obou směrech přejedou oba konce bez skoku vozu nebo koleje o 5 cm', () => {
  const { ctx, overhead, transit } = tramScene();
  const data = JSON.parse(read('transit.json').toString()) as TransitData;
  const rides = new Set<string>();
  for (const route of data.routes) {
    if (route.mode !== 'tram' || !['17', '93'].includes(route.short)) continue;
    for (const v of route.variants) {
      const track = new Polyline(tramTrack(route, v));
      const a = track.project(1087, -2653), b = track.project(1016, -2900);
      if (a.d > 8 || b.d > 8) continue;
      const mesh = new Object3D();
      let previous: number | undefined, floor: number | undefined, worst = 0;
      // 30 km/h, krok 20 cm včetně 20 m ulice před mostem a za ním.
      for (let s = Math.min(a.s, b.s) - 20; s < Math.max(a.s, b.s) + 20; s += 0.2) {
        const [x, z, heading] = track.sample(s), y = collision.groundAt(x, z).y;
        mesh.position.set(x, y, z);
        ctx.camera.position.copy(mesh.position);
        overhead.clock += 0.024;
        overhead.update(ctx.camera.position);
        transit.seatTram(mesh, TRAM_SEATS.articulated, track, s, heading);
        if (previous !== undefined && floor !== undefined) worst = Math.max(worst, Math.abs(previous - mesh.position.y), Math.abs(floor - y));
        previous = mesh.position.y;
        floor = y;
      }
      expect(worst, route.short + ' ' + v.dir).toBeLessThan(0.05);
      rides.add(route.short + '/' + v.dir);
    }
  }
  expect(rides.size).toBe(4);
});

it('severní chodník a celý zúžený přesah mají souvislou desku až ke koleji', () => {
  const { p } = base.bridges.find(r => r.id === 238128780)!;
  const dx = p.at(-2)! - p[0], dz = p.at(-1)! - p[1], length = Math.hypot(dx, dz);
  for (const u of [-7, 6.9, 7, 7.2, 7.25, 7.3]) for (let d = 0.1; d < length; d += 0.2) {
    const x = p[0] + (dx * d + dz * u) / length, z = p[1] + (dz * d - dx * u) / length;
    if (bridges.deckAt(x, z) === null || !collision.groundAt(x, z).bridge) throw Error('Chybí deska ' + [x, z]);
  }
});

it('střed mezi kolejemi nepropadá k řece ani na obou nájezdech', () => {
  const rails = base.bridgeRails.filter(r => r.id === 238128781 || r.id === 407680624);
  const a = new Polyline(Array.from(rails[0].p)), b = new Polyline(Array.from(rails[1].p));
  const mid = (s: number) => {
    const [x, z, h] = a.sample(Math.max(0, Math.min(a.length, s)));
    const [xx, zz] = b.sample(b.length * (1 - Math.max(0, Math.min(1, s / a.length))));
    const extra = s < 0 ? s : Math.max(0, s - a.length);
    return [(x + xx) / 2 + extra * Math.sin(h), (z + zz) / 2 + extra * Math.cos(h)];
  };
  expect(maxStep([...mid(-7), ...mid(a.length + 7)], 0.2)).toBeLessThan(0.08);
});

it.each([394315787, 305916019])('cyklostezka %i vede pod celým nájezdem', (id) => {
  const lower = tile.roads.find((r: { id: number }) => r.id === id)!;
  const line = new Polyline(Array.from(lower.p));
  for (const side of [-1, 0, 1]) {
    for (let s = 0; s <= line.length; s += 0.1) {
      const [cx, cz, yaw] = line.sample(s);
      const x = cx + side * Math.cos(yaw), z = cz - side * Math.sin(yaw);
      if (x < 995 || x > 1045) continue;
      const y = terrain.heightAt(x, z);
      const floor = collision.groundAt(x, z, y);
      expect(floor.y, `spodní cesta ${x}, ${z}`).toBeCloseTo(y, 2);
      expect(bridges.deckAt(x, z, y + 1.2)).toBeNull();
      const bottom = collision.soffitAt(x, z, y);
      if (bottom !== undefined) expect(bottom - y, `průchod ${x}, ${z}`).toBeGreaterThan(2);
    }
  }
});

it('tři horní větve v uzlu 3107027402 mají společnou výšku vedle vozovky', () => {
  const joint = bridges.deckAt(1035.6, -2888.7)!;
  expect(joint - terrain.heightAt(1035.6, -2888.7)).toBeGreaterThan(2.3);
  for (const id of [262281980, 305974710, 305974720]) {
    const line = new Polyline(Array.from(base.bridges.find((r: { id: number }) => r.id === id)!.p));
    for (let s = 0; s <= 5; s += 0.1) {
      const [x, z] = line.sample(id === 262281980 ? line.length - s : s);
      expect(bridges.deckAt(x, z)).not.toBeNull();
      expect(bridges.deckAt(x, z, joint - 0.6), `větev ${id} po ${s} m`).toBeNull();
    }
  }
});

it('zářez druhé stezky se vejde do podrobné sítě terénu', () => {
  const patch = stefanikTerrainJoin(terrainData, terrainData, 'troja');
  const clip = stefanikClipmap(buildClipmapGeometry(10, 8), patch, 960, -2880, 1);
  expect(clip.getAttribute('position').count).toBeLessThan(65536);
  clip.dispose();
  patch.dispose();
});

it('Pod Lisem nekreslí na svah pod deskou stopčáru ani konec vozovky', () => {
  for (const id of [173751819, 352734697]) {
    const road = tile.roads.find((r: { id: number }) => r.id === id)!;
    const i = id === 173751819 ? 0 : road.p.length - 2;
    const { p } = trojaGround(road);
    expect(Math.hypot(p[i] - road.p[i], p[i + 1] - road.p[i + 1])).toBeCloseTo(7, 3);
  }
  const geo = new RoadIndex(readRoads()).build(tile, terrainData);
  for (const g of geo) if (g) for (let i = 0; i < g.position.length / 3; i++) {
    const x = g.position[i * 3], z = g.position[i * 3 + 2];
    if (x < 1020 || x > 1032 || z < -2905 || z > -2896) continue;
    const kind = (g.road[4 * i + 3] >> 8) & 15;
    expect(kind).not.toBe(KIND.stopline);
    expect(kind).not.toBe(KIND.carriage);
  }
}, 30000);
