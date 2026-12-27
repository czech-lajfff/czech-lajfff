import { areaOf, tileNear, worldNear } from '../lib/worldNear';
import { inStages } from '../lib/inStages';
import { readFileSync } from 'node:fs';
import { Box3, Ray, Triangle, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { laneOffset } from '../../src/roads/trafficLogic';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitUnderpassLinks } from '../../src/roads/underpassLinks';
import { liveLanes } from '../../src/roads/trafficNetwork';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
const data = readRoads();
const originalCount = data.edges.a.length;
fitUnderpassLinks(data);
const graph = new RoadGraph(data);
const lane = [[316, -854.3], [325.4, -855.2], [342, -857.2], [372, -863.7], [403.6, -872.1], [418.2, -876.3], [473.4, -892.4]];

// V lokálních souřadnicích každého úseku ověř celý objem mezi
// sousedními řezy. Samotné paprsky by minuly tenký bok horní vozovky.
function checkWalls(walls: Triangle[], collision: Collision) {
  const box = new Box3(), local = new Triangle();
  let hint = Infinity;
  for (let i = 1; i < lane.length; i++) {
    const [x, z] = lane[i - 1], [ex, ez] = lane[i];
    const length = Math.hypot(ex - x, ez - z), dx = (ex - x) / length, dz = (ez - z) / length;
    const project = (v: Vector3, out: Vector3) => out.set(
      (v.x - x) * dx + (v.z - z) * dz, v.y, (v.z - z) * dx - (v.x - x) * dz);
    const near: Triangle[] = [];
    box.min.set(0, 4, -1.75);
    box.max.set(length, 12, 1.75);
    for (const t of walls) {
      project(t.a, local.a);
      project(t.b, local.b);
      project(t.c, local.c);
      if (box.intersectsTriangle(local)) near.push(local.clone());
    }
    const n = Math.ceil(length / 0.25);
    for (let j = 0; j <= n; j++) {
      const s = j * length / n, y = collision.groundAt(x + dx * s, z + dz * s, hint).y;
      if (j > 0) {
        box.min.set((j - 1) * length / n, Math.min(hint, y), -1.75);
        box.max.set(s, Math.max(hint, y) + 3.8, 1.75);
        if (near.some(t => box.intersectsTriangle(t))) throw new Error(`Stěna v průjezdu u ${x + dx * s}, ${z + dz * s}`);
      }
      hint = y;
    }
  }
}

it('zachová čísla původních hran a spojí obě rampy pro provoz jen na východ', () => {
  const { edges, ways } = data;
  const e = edges.way.indexOf(ways.id.indexOf(106516483));
  expect(e).toBe(originalCount);
  fitUnderpassLinks(data);
  expect(edges.a.length).toBe(originalCount + 4);
  expect(graph.allowed(e, true, 'car')).toBe(true);
  expect(graph.allowed(e, false, 'car')).toBe(false);
  const live = liveLanes(data);
  expect(live[2 * e + 1]).toBe(1);
  expect(live[2 * e]).toBe(0);
  const a = graph.nearest(342, -857.2, 'car', 1, i => ways.id[edges.way[i]] === 22897804)!;
  const b = graph.nearest(418.2, -876.3, 'car', 1)!;
  expect(graph.route(a, b, 'car')?.length).toBeCloseTo(78.6, 0);
});

inStages('udrží pod mostem světlost a spojitou výšku v celé šířce vozovky', 6, function* () {
  const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  const ids = stefanikSurfaceIds(world);
  const local = { ...world, bridges: world.bridges.filter(w => ids.has(w.id)), bridgeRails: world.bridgeRails.filter(r => ids.has(r.id)) };
  yield;
  // Terén u nábřeží závisí na mostech do 12 m, stačí proto mosty kolem podjezdu.
  fitStartTerrain(grid, { water: world.water, bridges: worldNear(world, areaOf(lane.flat())).bridges });
  yield;
  levelStreetGround(grid);
  yield;
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  yield;
  const bridges = new Bridges(local, terrain), collision = new Collision(terrain, bridges);
  const roads = new RoadIndex(data);
  const walls: Triangle[] = [], normal = new Vector3();
  function addWall(a: Vector3, b: Vector3, c: Vector3) {
    const t = new Triangle(a, b, c);
    if (Math.abs(t.getNormal(normal).y) < 0.001 && normal.lengthSq() > 0) walls.push(t);
  }
  for (const tx of [0, 1]) {
    yield;
    const geo = roads.build(tileNear(decodeTile(read(`world/t_${tx}_-2.bin`)), 395, -872, 200), grid);
    yield;
    for (const g of geo) if (g) {
      const vertex = (i: number) => new Vector3().fromArray(g.position, 3 * g.index[i]);
      for (let i = 0; i < g.index.length; i += 3) {
        const a = vertex(i);
        if (a.x >= 280 && a.x <= 510 && a.z >= -930 && a.z <= -815) addWall(a, vertex(i + 1), vertex(i + 2));
      }
    }
    collision.setBanks(`${tx},-2`, banksOf(geo));
    collision.setRaisedRoads(`${tx},-2`, raisedOf(geo), { minX: tx * 500, minZ: -1000, maxX: (tx + 1) * 500, maxZ: -500 });
  }
  yield;
  // Paprsek zdola do skutečné mostovky, včetně nosníků.
  const mesh = bridges['batch'].mesh, { index, attributes: { position } } = mesh.geometry;
  const triangles: Vector3[][] = [];
  for (const { fullId } of bridges['cells']) {
    const { indexStart, indexCount } = mesh.getGeometryRangeAt(fullId)!;
    for (let i = indexStart; i < indexStart + indexCount; i += 3) {
      const first = index!.getX(i);
      if (Math.abs(position.getX(first) - 394) < 115 && Math.abs(position.getZ(first) + 870) < 65) {
        const vertex = (j: number) => new Vector3().fromBufferAttribute(position, index!.getX(i + j));
        addWall(vertex(0), vertex(1), vertex(2));
      }
      if (Math.abs(position.getX(first) - 388) > 45 || Math.abs(position.getZ(first) + 868) > 38) continue;
      triangles.push([0, 1, 2].map(j => new Vector3().fromBufferAttribute(position, index!.getX(i + j))));
    }
  }
  checkWalls(walls, collision);
  yield;
  const ray = new Ray(new Vector3(), new Vector3(0, 1, 0)), hit = new Vector3();
  for (const path of [lane, [...lane].reverse()]) for (const off of [-2.9, -1.4, 0, 1.4, 2.9]) {
    let previous = Infinity, step = 0, room = Infinity, slope = 0;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = path[i - 1], [c, d] = path[i], n = Math.ceil(Math.hypot(c - a, d - b) / 0.45);
      for (let j = 0; j <= n; j++) {
        const x = a + (c - a) * j / n + 0.26 * off, z = b + (d - b) * j / n + 0.966 * off;
        const y = collision.groundAt(x, z, previous).y;
        if (j > 0) {
          const dy = Math.abs(y - previous);
          step = Math.max(step, dy);
          slope = Math.max(slope, dy * n / Math.hypot(c - a, d - b));
        }
        // Ověřit i boční náraz do opěrných zdí, které nejsou součástí výškové mapy.
        if (Math.abs(off) <= 1.4 && collision.resolve(x, z, 0.95, y, 3.8).hit) {
          throw new Error(`Překážka v pruhu u ${x}, ${z}`);
        }
        previous = y;
        if (x < 367 || x > 410) continue;
        ray.origin.set(x, -10, z);
        for (const [v, w, u] of triangles) {
          if (ray.intersectTriangle(v, w, u, false, hit)) room = Math.min(room, hit.y - y);
        }
      }
    }
    expect(slope).toBeLessThanOrEqual(0.08);
    expect(step, String(off)).toBeLessThanOrEqual(0.05);
    expect(Number.isFinite(room)).toBe(true);
    expect(room).toBeGreaterThanOrEqual(4.1);
  }
}, { setupSteps: 5 });

it('propojí spodní nábřeží Edvarda Beneše pod Čechovým mostem jen k východu', () => {
  const { edges, ways } = data;
  const e = edges.way.indexOf(ways.id.indexOf(52953337));
  expect(e).toBe(originalCount + 1);
  const live = liveLanes(data);
  expect(live[2 * e + 1]).toBe(1);
  expect(live[2 * e]).toBe(0);
  expect(graph.allowed(e, false, 'car')).toBe(false);
  const a = graph.nearest(-386, -679.36, 'car', 1)!;
  const b = graph.nearest(-291.4, -717.9, 'car', 1)!;
  expect(graph.route(a, b, 'car')?.length).toBeCloseTo(102.6, 0);
});

it('vede auta a pěší po vozovce pod Čechovým mostem a zachová horní patro', () => {
  const world = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const bridges = new Bridges(world, terrain), collision = new Collision(terrain, bridges);
  const geo = new RoadIndex(data).build(decodeTile(read('world/t_-1_-2.bin')), grid);
  collision.setBanks('-1,-2', banksOf(geo));
  collision.setRaisedRoads('-1,-2', raisedOf(geo), { minX: -500, minZ: -1000, maxX: 0, maxZ: -500 });
  // I několik milimetrů mezi pásy ukáže v pohledu z boku světlou dlažbu pod nimi.
  const length = Math.hypot(38.6, 18);
  for (const [x, z, y] of [[-359.3, -692.3, 7.551], [-320.7, -710.3, 6.97]]) {
    for (const offset of [-5, 0, 5]) {
      const px = x + offset * 18 / length, pz = z + offset * 38.6 / length;
      const seam = [];
      for (const part of geo) if (part) {
        const p = part.position;
        for (let i = 0; i < p.length; i += 3) {
          if (Math.abs(p[i + 1] - y - 0.056) < 0.01 && Math.hypot(p[i] - px, p[i + 2] - pz) < 0.02) {
            seam.push(p.slice(i, i + 3));
          }
        }
      }
      expect(seam).toHaveLength(2);
      expect(seam[0]).toEqual(seam[1]);
    }
  }
  const points = [[-386, -679.36], [-359.3, -692.3], [-320.7, -710.3], [-312.4, -712.8], [-291.4, -717.9]];
  // Skutečný podhled, nikoliv jen rozdíl mezi dvěma výškovými funkcemi.
  const ceiling: Triangle[] = [], surface: Triangle[] = [];
  const deck = bridges.cech!.deck;
  for (let i = 0; i < deck.length; i += 9) {
    const t = new Triangle(...[0, 3, 6].map(k => new Vector3().fromArray(deck, i + k)));
    if (t.getNormal(new Vector3()).y < -0.5) ceiling.push(t);
  }
  for (const part of geo) if (part) {
    for (let i = 0; i < part.index.length; i += 3) {
      const first = 3 * part.index[i];
      if (part.position[first + 1] < 6.8 || part.position[first + 1] > 8.2 || Math.abs(part.position[first] + 340) > 60) continue;
      const t = new Triangle(...[0, 1, 2].map(k => new Vector3().fromArray(part.position, 3 * part.index[i + k])));
      if (t.getNormal(new Vector3()).y > 0.5) surface.push(t);
    }
  }
  const ray = new Ray(), hit = new Vector3(), truck = BODY_SPECS.wasteTruck;
  const min = new Map<number, number>();
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1], dx = points[i][0] - x, dz = points[i][1] - z;
    const length = Math.hypot(dx, dz), n = Math.ceil(length / 0.25);
    const way = data.ways.id.indexOf(i === 1 ? 28159126 : i === 2 ? 52953337 : 1215035747);
    const lane = laneOffset(data.ways.w[way], data.ways.lanes[way], true, 0);
    for (let j = 0; j <= n; j++) for (let offset = -5; offset <= 5; offset += 0.25) {
      const px = x + j / n * dx - dz / length * offset, pz = z + j / n * dz + dx / length * offset;
      const y = collision.groundAt(px, pz, -Infinity).y;
      const soffit = collision.soffitAt(px, pz, y);
      ray.origin.set(px, 9, pz);
      ray.direction.set(0, 1, 0);
      let bottom = Infinity, asphalt = -Infinity;
      for (const t of ceiling) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) bottom = Math.min(bottom, hit.y);
      if (soffit === undefined && bottom === Infinity) continue;
      if (soffit === undefined) throw Error(`Chybí kolize podhledu u ${px}, ${pz}`);
      ray.direction.set(0, -1, 0);
      for (const t of surface) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit)) asphalt = Math.max(asphalt, hit.y);
      if (!Number.isFinite(asphalt) && Math.abs(offset) === 5) continue;
      const side = Math.abs(offset - lane);
      const limit = i === 2 && side <= 2.5 ? 3.5 : i === 1 && side <= 1.5 ? 3.4 : 3;
      const room = bottom - asphalt;
      if (!Number.isFinite(room) || Math.abs(bottom - soffit) > 0.001 || room < limit ||
        (side <= truck.width / 2 && room < truck.height)) {
        throw Error(`Řez ${px}, ${pz} v odstupu ${offset}: ${asphalt} až ${bottom}, kolize ${soffit}, mez ${limit}`);
      }
      min.set(limit, Math.min(min.get(limit) ?? Infinity, room));
    }
  }
  // Na západním nájezdu přesah při dnešní stopě končí před okrajem ±1,5 m.
  expect(min.get(3.4) ?? Infinity).toBeGreaterThanOrEqual(3.4);
  expect(min.get(3.5)).toBeGreaterThanOrEqual(3.5);
  expect(min.get(3)).toBeGreaterThanOrEqual(3);
  // Původní horní povrch ve třech řezech předmostí.
  for (const [x, z, y] of [[-384.037, -684.758, 11.350], [-360.145, -694.113, 11.391], [-348.773, -692.795, 11.322]]) {
    expect(bridges.deckAt(x, z)).toBeCloseTo(y, 2);
  }
  for (const route of [points, [...points].reverse()]) for (const offset of [-3, 0, 3]) {
    let y = -Infinity, count = 0;
    for (let i = 1; i < route.length; i++) {
      const [x, z] = route[i - 1], dx = route[i][0] - x, dz = route[i][1] - z;
      const length = Math.hypot(dx, dz), n = Math.ceil(length / 0.4);
      for (let j = 0; j <= n; j++) {
        const px = x + j / n * dx - dz / length * offset, pz = z + j / n * dz + dx / length * offset;
        const g = collision.groundAt(px, pz, y);
        if (g.bridge || g.water || g.y < 6.95 || g.y > 9 || ((i > 1 || j) && Math.abs(y - g.y) > 0.15)) {
          throw Error(`Patro u ${px}, ${pz}: ${y} → ${g.y}`);
        }
        y = g.y;
        const top = collision.groundAt(px, pz);
        if (top.bridge) {
          expect(collision.streetAt(px, pz).y).toBeCloseTo(y, 3);
          expect(collision.soffitAt(px, pz, y)! - y - 0.056).toBeGreaterThanOrEqual(3);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(50);
  }
}, 30000);
