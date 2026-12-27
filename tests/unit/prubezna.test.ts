import { buildingGrid, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { canopyColumns, isOpenCanopy } from '../../src/world/openCanopy';
import { markCanopies } from '../../src/world/canopyMarks';
import { stationHeight } from '../../src/world/prubeznaStation';
import { inStages } from '../lib/inStages';
import { worldNear } from '../lib/worldNear';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { FURN_KINDS, decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitUnderpassLinks } from '../../src/roads/underpassLinks';
import { liveLanes } from '../../src/roads/trafficNetwork';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain, buildClipmapGeometry } from '../../src/world/Terrain';
import { stationWalks, prubeznaRoads, placeStationShelter } from '../../src/world/prubezna';
import { contactHeight } from '../../src/transit/tramWireHeight';
import { TramOverhead } from '../../src/transit/tramOverhead';
import type { GameCtx } from '../../src/core/ctx';
import type { LoadedTile } from '../../src/world/WorldStream';
import { stefanikTerrainJoin, stefanikClipmap } from '../../src/world/stefanikTerrainJoin';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const data = readRoads();
it('doplní obě jednosměrky právě jednou a ponechá předchozí hrany na místě', () => {
  const n = data.edges.a.length;
  fitUnderpassLinks(data);
  fitUnderpassLinks(data);
  expect(data.edges.a.length).toBe(n + 4);
  const graph = new RoadGraph(data),
    live = liveLanes(data);
  for (const { id } of prubeznaRoads) {
    const e = data.edges.way.indexOf(data.ways.id.indexOf(id));
    expect(e).toBeGreaterThanOrEqual(n + 2);
    expect(graph.allowed(e, true, 'car')).toBe(true);
    expect(graph.allowed(e, false, 'car')).toBe(false);
    expect(live[2 * e + 1]).toBe(1);
  }
});

it('přesune jen přístřešek na chodník mimo průjezd svozu', () => {
  const { furn } = decodeTile(read('world/t_11_5.bin'));
  const original = furn!.slice();
  placeStationShelter(furn!);
  placeStationShelter(furn!);
  const i = original.findIndex((x, i) => i % 4 === 0 && Math.hypot(x - 5943.8, original[i + 1] - 2790.2) < 0.05);
  expect(original[i + 2]).toBe(FURN_KINDS.indexOf('shelter'));
  const roadX = 5940.3 + ((2807.7 - furn![i + 1]) * 5.2) / 24.4;
  expect(furn![i] - roadX).toBeGreaterThan(4.2 / 2 + 0.75);
  original.set([5949.6, 2791.35], i);
  expect(furn).toEqual(original);
});

it('mimo Průběžnou zachová plnou výšku troleje', () => {
  expect(contactHeight(400, 2827)).toBe(5.7);
  expect(contactHeight(5928, 2740)).toBe(5.7);
  expect(contactHeight(5928, 2912)).toBe(5.7);
  expect(contactHeight(5928, 2827)).toBe(4.45);
});

inStages('měří průjezd, chodníky, horní nástupiště a obě troleje', 11, function* () {
  const world = decodeBase(read('world/base.bin')),
    grid = decodeTerrain(read('terrain.bin'));
  // dlaždice 11,5 s podjezdem; nábřeží u Vltavy leží přes 5 km odtud a výšky tady nemění
  const local = worldNear(world, { minX: 5500, minZ: 2500, maxX: 6000, maxZ: 3000 });
  fitStartTerrain(grid, local);
  yield;
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  yield;
  const bridges = new Bridges(local, terrain);
  yield;
  const collision = new Collision(terrain, bridges),
    roads = new RoadIndex(data);
  const tile = decodeTile(read('world/t_11_5.bin'));
  yield;
  const geo = roads.build(tile, grid);
  const patch = stefanikTerrainJoin(grid, grid, 'prubezna');
  const clip = stefanikClipmap(buildClipmapGeometry(10, 8), patch, 5920, 2880, 1);
  expect(clip.getAttribute('position').count).toBeLessThan(65536);
  const walks = tile.roads.filter((r) => stationWalks.has(r.id));
  expect(walks).toHaveLength(5);
  for (const { id, p } of walks) {
    let jump = 0,
      prev = 0,
      min = Infinity;
    for (let i = 0; i <= 800; i++) {
      const x = p[0] + ((p[2] - p[0]) * i) / 800,
        z = p[1] + ((p[3] - p[1]) * i) / 800;
      const h = collision.groundAt(x, z, 56).y;
      min = Math.min(h, min);
      if (prev) jump = Math.max(jump, Math.abs(h - prev));
      prev = h;
    }
    expect(min, String(id)).toBeGreaterThan(54.5);
    expect(jump, String(id)).toBeLessThan(0.05);
  }
  collision.setBanks('11,5', banksOf(geo));
  collision.setRaisedRoads('11,5', raisedOf(geo), { minX: 5500, minZ: 2500, maxX: 6000, maxZ: 3000 });
  const deck = bridges.prubezna!;
  expect(deck).toBeDefined();
  const placed: PlacedBuilding[] = tile.buildings.map(rec => ({
    rec, base: 55, top: 55 + rec.h, streetHeight: (x, z) => terrain.heightAt(x, z),
  }));
  markCanopies(tile, placed, buildingGrid(placed, b => isOpenCanopy(b.rec)).inOther, world.passages, stationHeight(deck.floorFaces.slice()));
  const roofs = placed.filter(b => b.canopyPosts?.length);
  const posts = new Collision(terrain, bridges);
  posts.addTile('11,5', roofs.map(({ rec, base, top, canopyPosts }) => ({ rec, base, top, canopyPosts })), tile.roads);
  let checked = 0;
  for (const b of roofs) {
    for (const { p, base } of canopyColumns(b.rec, b.top, b.streetHeight!, b.canopyPosts!)) {
      const x = (p[0] + p[4]) / 2, z = (p[1] + p[5]) / 2;
      const floor = deck.floorAt(x, z);
      if (floor === null) {
        expect(base).toBeCloseTo(terrain.heightAt(x, z) - 0.2, 5);
        continue;
      }
      checked++;
      expect(base).toBeGreaterThanOrEqual(floor - 0.3);
      expect(base).toBeLessThanOrEqual(floor);
      const wall = posts.vehicleSegmentsNear(x, z, 1, floor - 0.3, 1)
        .find(s => s.ax === p[0] && s.az === p[1]);
      expect(wall?.base).toBeCloseTo(base, 5);
    }
  }
  expect(checked).toBe(18);
  yield;
  for (const [u, w] of [
    [-8, 5],
    [8, 5],
    [-1.6, 1.75],
    [1.6, 1.75],
    [-15.6, 1],
    [15.6, 1],
  ]) {
    let min = Infinity,
      step = 0;
    let half = false;
    for (let b = -w; b < w + 0.001; b += 0.05) {
      if (w === 5 && !half && b >= 0) { half = true; yield; }
      let prev = 0;
      for (let j = 0; j <= 1200; j++) {
        const z = 2795 + j * 0.05,
          x = 5928.2 - 0.212 * (z - 2827) + u + b;
        const y = collision.groundAt(x, z, 50).y,
          top = deck.underside(x, z),
          free = top == null ? Infinity : top - y - (w === 5 ? 0.056 : 0);
        if (prev) step = Math.max(step, Math.abs(y - prev));
        prev = y;
        min = Math.min(min, free);
      }
    }

    expect(min, String(u)).toBeGreaterThanOrEqual(w === 1 ? 4 : 4.6);
    expect(Number.isFinite(min)).toBe(true);
    expect(step).toBeLessThan(0.02);
    yield;
  }
  const loaded = { key: '11,5', tx: 11, tz: 5, data: tile } as unknown as LoadedTile;
  const oh = new TramOverhead({
    terrain,
    collision,
    world: {
      onTileLoaded: [],
      onTileUnloaded: [],
      forEachTile: (f: (t: LoadedTile) => void) => f(loaded),
      tilesNear: () => [loaded],
    },
  } as unknown as GameCtx);
  oh.update(new Vector3(5928, 51, 2827));
  const g = oh.wire.geometry,
    p = g.getAttribute('position');
  let clearance = Infinity,
    count = 0;
  for (let i = 0; i < g.drawRange.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = p.getY(i),
      underside = deck.underside(x, z);
    if (underside === null) continue;
    clearance = Math.min(clearance, underside - y);
    count++;
  }

  expect(count).toBeGreaterThan(100);
  expect(clearance).toBeGreaterThanOrEqual(0.15);
}, { setupSteps: 3 });
