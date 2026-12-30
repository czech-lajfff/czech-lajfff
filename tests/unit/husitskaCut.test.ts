import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { footingOf } from '../../src/world/footing';
import { raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);

it('Husitská odkryje obě koleje v jedné dávce terénu a zachová chůzi po cestách', () => {
  const world = decodeBase(read('world/base.bin')), tile = decodeTile(read('world/t_2_0.bin'));
  const tracks = [910376813, 910376814].map(id => world.bridgeRails.find(rail => rail.id === id)!);
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const view = new Vector3(1341.3, 25, 77.6);
  const road = new RoadIndex(readRoads()).build(tile, grid);
  function scene(cut: boolean) {
    const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
    if (!cut) terrain.installHusitskaCut = () => {};
    const bridges = new Bridges(world, terrain), collision = new Collision(terrain, bridges, []);
    const key = '2,0';
    collision.addTile(key, [], tile.roads);
    collision.setRaisedRoads(key, raisedOf(road), { minX: 1000, minZ: 0, maxX: 1500, maxZ: 500 });
    collision.setFooting(key, footingOf(road));
    terrain.follow(view);
    return { terrain, bridges, collision };
  }
  const before = scene(false), after = scene(true), { geometry } = after.terrain.mesh;
  const count = (terrain: Terrain) => terrain.mesh.geometry.drawRange.count / 3;
  const delta = count(after.terrain) - count(before.terrain);
  expect(delta).toBeGreaterThan(0);
  expect(delta).toBeLessThanOrEqual(300);
  expect(Array.isArray(after.terrain.mesh.material)).toBe(false);
  expect(geometry.groups).toHaveLength(0);

  const position = geometry.getAttribute('position'), morph = geometry.getAttribute('aMorph');
  const pos = (i: number) => new Vector3(position.getX(i), position.getY(i), position.getZ(i)).add(after.terrain.mesh.position);
  const triangles: Vector3[][] = [];
  for (let i = 0; i < geometry.drawRange.count; i += 3) {
    const index = geometry.index!;
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!ids.every(id => morph.getZ(id) < 0)) continue;
    const points = ids.map(pos);
    if (points.every(point => point.x >= 1290 && point.x <= 1320 && point.z >= 60 && point.z <= 80)) triangles.push(points);
  }
  const surface = (x: number, z: number) => {
    for (const [a, b, c] of triangles) {
      const dx = x - a.x, dz = z - a.z, bx = b.x - a.x, bz = b.z - a.z, cx = c.x - a.x, cz = c.z - a.z;
      const area = bx * cz - bz * cx;
      if (Math.abs(area) < 1e-8) continue;
      const u = (dx * cz - dz * cx) / area, v = (bx * dz - bz * dx) / area;
      if (u >= -1e-5 && v >= -1e-5 && u + v <= 1 + 1e-5) return a.y + u * (b.y - a.y) + v * (c.y - a.y);
    }
    return NaN;
  };
  expect(triangles.length).toBeGreaterThan(0);
  for (const { id, p } of tracks) {
    const line = new Polyline(Array.from(p));
    let oldCover = -Infinity, newCover = -Infinity, same = 0;
    for (let s = 0.05; s < line.length; s += 0.05) {
      const [ax, az, heading] = line.sample(s);
      for (const offset of [-0.7575, -0.6775, 0.6775, 0.7575]) {
        const x = ax + offset * Math.cos(heading), z = az - offset * Math.sin(heading);
        const deck = before.bridges.deckAt(x, z, undefined, id);
        expect(deck).not.toBeNull();
        if (deck === null) continue;
        expect(after.bridges.deckAt(x, z, undefined, id)).toBe(deck);
        const old = before.terrain.drawnHeightAt(x, z), next = after.terrain.drawnHeightAt(x, z);
        oldCover = Math.max(oldCover, old - deck - 0.07);
        newCover = Math.max(newCover, next - deck - 0.07);
        if (next !== old) {
          expect(after.terrain.heightAt(x, z)).toBeCloseTo(surface(x, z), 4);
          same++;
        }
      }
    }
    expect(oldCover).toBeGreaterThan(0.20);
    expect(newCover).toBeLessThan(-0.02);
    expect(same).toBeGreaterThan(40);
    console.log({ id, oldCover, newCover, samplesOnCut: same });
  }

  const [ax, az, bx, bz] = tracks[0].p, length = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / length, uz = (bz - az) / length;
  const perimeter = [[1.55, 0.08], [20.45, 0.08], [20.45, 1.27 + 0.067 * 20.45], [1.55, 1.27 + 0.067 * 1.55]];
  let maxTerrain = 0, maxWalking = 0;
  for (let edge = 0; edge < perimeter.length; edge++) {
    const [a, b] = perimeter[edge], [c, d] = perimeter[(edge + 1) % perimeter.length];
    for (let i = 0; i <= 200; i++) {
      const s = a + (c - a) * i / 200, t = b + (d - b) * i / 200;
      const x = ax + s * ux + t * uz, z = az + s * uz - t * ux;
      const old = before.terrain.drawnHeightAt(x, z);
      maxTerrain = Math.max(maxTerrain, Math.abs(surface(x, z) - old));
      const hint = before.terrain.heightAt(x, z) + 0.05;
      const from = before.collision.groundAt(x, z, hint), to = after.collision.groundAt(x, z, hint);
      expect(from.bridge && to.bridge).toBe(true);
      maxWalking = Math.max(maxWalking, Math.abs(to.y - from.y));
    }
  }
  expect(maxTerrain).toBeLessThan(0.001);
  expect(maxWalking).toBe(0);
  console.log({ patchTriangles: triangles.length, additionalTriangles: delta, maxTerrain, maxWalking });

  for (const path of tile.roads.filter(r => [159059969, 445727759, 172856024, 172856029].includes(r.id))) {
    const line = new Polyline(Array.from(path.p));
    for (let s = 0; s <= line.length; s += 0.25) {
      const [ax, az, heading] = line.sample(s);
      if (ax < 1270 || ax > 1360 || az < 40 || az > 110) continue;
      for (const offset of [0, -path.w / 2, path.w / 2]) {
        const x = ax + offset * Math.cos(heading), z = az - offset * Math.sin(heading);
        const y = before.collision.streetAt(x, z).y;
        expect(after.collision.feetAt(x, z, y)).toBeCloseTo(before.collision.feetAt(x, z, y), 5);
      }
    }
  }
}, 30_000);
