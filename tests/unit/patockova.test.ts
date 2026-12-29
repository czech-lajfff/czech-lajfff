import { Player } from '../../src/player/Player';
import { Polyline } from '../../src/core/util';
import { readFileSync } from 'node:fs';
import { DoubleSide, Raycaster, Vector3, type Mesh, type Material } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { patockovaSteps } from '../../src/world/patockova';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { raisedOf, banksOf } from '../../src/world/raisedRoads';

it('Patočkova pod oběma pásy a pěší přechod v obou směrech', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain), city = new Collision(terrain, bridges);
  const tile = decodeTile(read('world/t_-9_0.bin'));
  const geo = new RoadIndex(readRoads()).build(tile, grid);
  city.setRaisedRoads('-9,0', raisedOf(geo), { minX: -4500, maxX: -4000, minZ: 0, maxZ: 500 });
  city.setBanks('-9,0', banksOf(geo));
  const mesh = bridges.group.getObjectByName('bridges') as Mesh;
  (mesh.material as Material).side = DoubleSide;
  for (const offset of [-1.5, 0, 1.5]) {
    let y = 119, count = 0;
    for (let i = -50; i <= 80; i++) {
      const x = -4036.51 + i * 0.09256 + offset * 0.3784, z = 231.57 - i * 0.03784 + offset * 0.9256;
      const g = city.groundAt(x, z, y);
      expect(Math.abs(g.y - y)).toBeLessThan(i === -50 ? 1 : 0.15);
      y = g.y;
      if (i === 12 || i === 38) {
        const ray = new Raycaster(new Vector3(x, y, z), new Vector3(0, 1, 0), 0, 8);
        const hit = ray.intersectObject(mesh)[0];
        expect(hit.distance).toBeGreaterThan(4.5);
        expect(hit.point.y).toBeCloseTo(124.54, 1);
      }
      const bottom = city.soffitAt(x, z, y);
      if (bottom !== undefined) {
        expect(bottom - y).toBeGreaterThan(3.5);
        count++;
      }
    }
    expect(count).toBeGreaterThan(50);
  }
  const path = (id: number) => {
    const p = base.bridges.find(r => r.id === id)!.p;
    return Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
  };
  // Kolizní schody nesmí zakrývat souvislá plocha sousední rampy.
  for (const id of [1316746770, 1316746775]) {
    const [[ax, az], [bx, bz]] = path(id);
    for (const t of [0.25, 0.5, 0.75]) {
      const x = ax + (bx-ax)*t, z = az + (bz-az)*t;
      const ray = new Raycaster(new Vector3(x, 128, z), new Vector3(0, -1, 0));
      expect(ray.intersectObject(mesh)[0].point.y).toBeCloseTo(city.groundAt(x, z).y, 1);
    }
  }
  const main = path(84631520);
  const north = [-4069.2, 164.9], south = [-4016.5, 278];
  const lines = [[north, ...main, south], [north, main[0], ...path(1316746772).reverse(), main[6], south]];
  for (const { id, p } of patockovaSteps) {
    lines.push([[p[0], p[1]], [p[2], p[3]], ...path(id < 1316746770 ? 1316746770 : 1316746775)]);
  }
  for (const line of lines) {
    for (const points of [line, [...line].reverse()]) {
      const [sx, sz] = points[0];
      let y = points.length === 4 && points[0] === line[3] ? 124.84 : terrain.heightAt(sx, sz);
      for (let j = 1; j < points.length; j++) {
        const [ax, az] = points[j-1], [bx, bz] = points[j];
        const n = Math.max(70, Math.ceil(Math.hypot(bx-ax, bz-az) * 5));
        for (let i = 0; i <= n; i++) {
          const x = ax + (bx-ax)*i/n, z = az + (bz-az)*i/n;
          const g = city.groundAt(x, z, y);
          expect(Math.abs(g.y-y), `${x},${z} ${y} -> ${g.y}`).toBeLessThan(0.18);
          expect(city.resolve(x, z, 0.3, g.y, 1.8).hit, `zeď ${x},${z}`).toBe(false);
          y = g.y;
        }
      }
      const [x,z] = points[points.length-1];
      expect(y).toBeCloseTo(city.groundAt(x, z, points.length === 4 && points[3] === line[3] ? 124.84 : terrain.heightAt(x,z)).y, 1);
    }
  }
  let run = false;
  const player = new Player({
    axis: (_: string, key: string) => Number(key === 'KeyW'),
    isDown: (key: string) => run && key === 'ShiftLeft', pressed: () => false, takeEdges: () => [],
  } as never, city);
  const failures: string[] = [];
  // Kontrola propadu vůči profilu osy i při pomalém pádu přes několik snímků.
  try {
    for (const [index, line] of lines.entries()) for (const reverse of [false, true]) {
      const points = reverse ? [...line].reverse() : line;
      for (const sprint of [false, true]) for (const side of [-1, 0, 1]) {
        run = sprint;
        const axis = new Polyline(points.flat());
        const track: number[] = [];
        for (let i = 0; i <= Math.ceil(axis.length * 5); i++) {
          const s = Math.min(axis.length, i / 5);
          const [x,z,h] = axis.sample(s);
          const width = index < 2 ? (0.32 + 0.43 * Math.max(0, Math.min(1, (z-211)/3, (239-z)/3))) : 0.18;
          track.push(x + Math.cos(h)*side*width, z - Math.sin(h)*side*width);
        }
        const route = new Polyline(track);
        const [sx, sz, yaw] = route.sample(0);
        player.spawn(sx, sz, yaw, index >= 2 && reverse ? 124.84 : terrain.heightAt(sx, sz));
        player.stamina = 1;
        let progress = 0, drop = 0, maxD = 0, below = 0;
        const heights = points.map(([x, z], i) => {
          const lower = index >= 2 && (reverse ? i >= 2 : i <= 1);
          return city.groundAt(x, z, lower ? terrain.heightAt(x,z) + 1.8 : Infinity).y;
        });
        for (let k = 0; k < Math.ceil(route.length * 25 + 100); k++) {
          const {s,d} = route.project(player.pos.x, player.pos.z);
          const station = axis.project(player.pos.x, player.pos.z).s;
          const j = Math.max(1, axis.cum.findIndex(t => t >= station));
          const fraction = (station - axis.cum[j-1]) / (axis.cum[j] - axis.cum[j-1]);
          const expected = heights[j-1] + fraction * (heights[j] - heights[j-1]);
          below = Math.max(below, expected - player.pos.y);
          progress = s;
          maxD = Math.max(maxD, d);
          if (s >= route.length - 0.3) break;
          const [x,z] = route.sample(Math.min(s + 0.45, route.length));
          const y = player.pos.y;
          if (sprint) player.stamina = 1; // Celou trasu v běhu i na dlouhé rampě.
          player.update(1/30, Math.atan2(x-player.pos.x,z-player.pos.z));
          drop = Math.max(drop, y - player.pos.y);
        }
        const [tx,tz] = route.sample(route.length);
        const delta = Math.abs(player.pos.y - (index >= 2 && !reverse ? 124.84 : terrain.heightAt(tx,tz)));
        if (!Number.isFinite(below + delta + maxD + drop + progress) || progress < route.length - 0.3 || below > 0.45 || drop > 0.32 || maxD > 0.65 || delta > 0.35)
          failures.push([index, +reverse, +sprint, side, progress, route.length, drop, maxD, delta, below, ...player.pos.toArray()].map(n=>n.toFixed(2)).join(' '));
      }
    }
  } finally { player.avatar.dispose(); }
  expect(failures).toEqual([]);
}, 30000);
