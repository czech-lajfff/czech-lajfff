import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { buildRoadTile, KIND } from '../../src/roads/roadGeometry';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitNarrowGraph, fitNarrowTile } from '../../src/roads/narrowStreets';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { laneOffset } from '../../src/roads/trafficLogic';
import { footSegs } from '../../src/city/StreetFurniture';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { parkingDirection } from '../../src/roads/parkingDirection';
import { prepareSignals } from '../../src/roads/signals';
import { placeSigns } from '../../src/roads/signs';
import { parkedLook } from '../../src/vehicles/StreetParking';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { resolveCapsule } from '../../src/vehicles/vehicleCollision';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { isArcade } from '../../src/world/passageRoad';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const bridges = new Bridges(base, terrain), passages = base.passages;
const collision = new Collision(terrain, bridges, passages.map(r => r.p), passages.map(r => r.w), passages.map(r => isArcade(r)));
const d = readRoads(), { edges, ways } = d;
fitNarrowGraph(d);
const graph = new RoadGraph(d);
const tiles = ['0_0', '0_-1', '1_-1', '-2_3'].map(key => {
  const t = decodeTile(read('world/t_' + key + '.bin'));
  fitNarrowTile(t);
  collision.addTile(key, t.buildings.map(rec => ({ rec, base: -10, top: 100 })), t.roads);
  return t;
});
const signals = prepareSignals(d);
const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(d));
crossings.ensureTile('1,-1');
const signs = placeSigns(graph, [], crossings.near(824, -480, 4), () => false);

it('pruhy Templové, Lodecké a jednosměrného výjezdu z Palackého mostu míjejí zdi i parapet', () => {
  // Původní stopy sondy pořád narazí. Oprava nesmí odstranit zeď ani parapet.
  expect(collision.resolve(323.8, -1.6, 1, 0).hit).toBe(true);
  expect(collision.resolve(826.8, -478.1, 1, 0).hit).toBe(true);
  expect(collision.resolve(-538.7, 1620.2, 1, 12.47).hit).toBe(true);
  const slots = tiles[1].cars!;
  let parked = 0;
  for (let k = 0; k < slots.length; k += 3) {
    const x = slots[k], z = slots[k + 1];
    if (Math.hypot(x - 322, z + 14) > 7) continue;
    const spec = BODY_SPECS[parkedLook(x, z).body];
    const segs = footSegs(x, z, parkingDirection(graph, x, z, slots[k + 2]), spec.width / 2, spec.length / 2, -0.3, 0.95);
    parked++;
    for (const { ax, az } of segs) expect(collision.inside(ax, az, 0)).toBe(false);
    collision.addSegs('park' + k, segs);
  }
  expect(parked).toBe(2);
  expect(signs).toHaveLength(2);
  collision.addSegs('signs', signs.flatMap(p => footSegs(p.x, p.z, p.h, 0.05, 0.05, -0.3, 2.8)));
  const car = BODY_SPECS.estate;
  const roads = tiles.flatMap(t => t.roads);
  for (const id of [215492982, 30066191, 996102486]) {
    const road = roads.find(r => r.id === id)!;
    const w = ways.id.indexOf(id);
    const hits = [];
    let count = 0;
    for (let e = 0; e < edges.a.length; e++) {
      if (edges.way[e] !== w) continue;
      expect(edges.flags[e] & EDGE.CAR_F).toBeTruthy();
      const one = !(edges.flags[e] & EDGE.CAR_B);
      expect(one).toBe(id === 996102486);
      const off = laneOffset(ways.w[w], ways.lanes[w], one, 0);
      if (one) expect(off).toBe(0);
      graph.forEachSeg(e, (ax, az, bx, bz, s) => {
        expect(road.p.some((a, k) => !(k % 2) && Math.hypot(ax - a, az - road.p[k + 1]) < 0.01
          && Math.hypot(bx - road.p[k + 2], bz - road.p[k + 3]) < 0.01)).toBe(true);
        expect(s + Math.hypot(bx - ax, bz - az)).toBeLessThanOrEqual(edges.len[e] + 0.001);
      });
      for (const sign of one ? [1] : [1, -1]) {
        count++;
        const steps = Math.ceil(edges.len[e] / 0.1);
        for (let i = 0; i <= steps; i++) {
          const { x, z, h } = graph.pointAt(e, edges.len[e] * i / steps);
          const px = x - sign * off * Math.cos(h), pz = z + sign * off * Math.sin(h);
          const y = one ? bridges.deckAt(px, pz) : 0;
          if (y === null) throw new Error('Chybí mostovka');
          const body = { x: px, z: pz, heading: sign > 0 ? h : h + Math.PI, base: y + 0.5,
            height: car.height - 0.5, halfLength: car.capsuleHalf, radius: car.capsuleRadius };
          const walls = collision.vehicleSegmentsNear(px, pz, 4, body.base, body.height);
          if (resolveCapsule(body, walls).hit) hits.push({ e, sign, i, px, pz });
        }
      }
    }
    expect(count).toBe(id === 996102486 ? 1 : 6);
    expect.soft(hits.slice(0, 3), id + ' – počet kolizí: ' + hits.length).toEqual([]);
  }
});

it('na konci Templové kryje dlažba oba boky pěšího průchodu', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_0_-1.bin'));
  fitNarrowTile(tile);
  const road = tile.roads.find(r => r.id === 215492982)!;
  const geo = buildRoadTile({
    rect: { minX: 0, minZ: -500, maxX: 500, maxZ: 0 },
    roads: [road], rails: [], junctions: new Map(), crossings: [], stops: [], height: () => 0,
    way: () => ({ cls: road.t, lanes: 1, w: road.w, flags: 0, surf: 1 }),
  });
  const paved = (x: number, z: number) => geo.some(g => {
    if (!g) return false;
    for (let i = 0; i < g.index.length; i += 3) {
      if (g.road[g.index[i] * 4 + 3] >> 8 !== KIND.footway) continue;
      const p = [0, 1, 2].flatMap(j => {
        const k = g.index[i + j] * 3;
        return [g.position[k], g.position[k + 2]];
      });
      if (pointInRing(x, z, p)) return true;
    }
    return false;
  });
  for (const x of [322.8, 326.9]) expect(paved(x, -3.8)).toBe(true);
});
