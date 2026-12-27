import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { charlesPedestrianPaths } from '../../src/world/charlesTerracePaths';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { nearestOnDeck, type StairRun } from '../../src/world/charlesLayout';
import { readRiver } from '../../tools/lib/river-files.mjs';

const RADIUS = 0.35;
const STEPS = [0.05, 0.1, 0.16, 0.22, 0.28];

function loadWorld() {
  const read = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const bridges = new Bridges(world, terrain);
  return { world, bridges, collision: new Collision(terrain, bridges), read };
}

function frame(run: StairRun, deck: { pts: ArrayLike<number>; heights: number[]; hw: number }) {
  const dx = run.bx - run.ax, dz = run.bz - run.az, len = Math.hypot(dx, dz) || 1;
  const ux = dx / len, uz = dz / len;
  const mx = (run.ax + run.bx) / 2, mz = (run.az + run.bz) / 2;
  let nx = -uz, nz = ux;
  const hit = nearestOnDeck([deck], mx, mz);
  if (hit && nx * (mx - hit.px) + nz * (mz - hit.pz) < 0) { nx = -nx; nz = -nz; }
  return { ux, uz, nx, nz, len };
}

function runFloor(run: StairRun, x: number, z: number) {
  const dx = run.bx - run.ax, dz = run.bz - run.az, len = Math.hypot(dx, dz) || 1;
  const along = ((x - run.ax) * dx + (z - run.az) * dz) / len;
  const across = (x - run.ax) * (-dz / len) + (z - run.az) * (dx / len);
  if (along < -0.05 || along > len + 0.05 || Math.abs(across) > run.hw + 0.05) return null;
  const t = along < 0 ? 0 : along > len ? 1 : along / len;
  return run.ha + (run.hb - run.ha) * t;
}

function insideSolid(runs: StairRun[], x: number, z: number, y: number) {
  return runs.some((run) => {
    const floor = runFloor(run, x, z);
    return floor !== null && floor - y > 0.45;
  });
}

function walk(
  collision: Collision,
  runs: StairRun[],
  x: number,
  z: number,
  yaw: number,
  step: number,
  reach: number,
) {
  let y = collision.groundAt(x, z, 12).y;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const n = Math.ceil(reach / step);
  for (let i = 0; i < n; i++) {
    x += dx * step;
    z += dz * step;
    const hit = collision.resolve(x, z, RADIUS, y);
    x = hit.x;
    z = hit.z;
    const next = collision.groundAt(x, z, y + 0.4).y;
    if (y - next > 0.45) return { fell: true, inside: false, x, y: next, z };
    if (insideSolid(runs, x, z, next)) return { fell: false, inside: true, x, y: next, z };
    y = next;
  }
  return { fell: false, inside: false, x, y, z };
}

it('Boky schodů na Kampu hráče neshodí a nepustí do zdi', () => {
  const { bridges, collision, read } = loadWorld();
  const runs = bridges.kampaStairs;
  expect(runs).toHaveLength(7);
  const charles = bridges.named.find((line) => line.name === 'Karlův most')!;
  const deck = { pts: charles.pts, heights: charles.heights, hw: charles.hw };

  const fails: string[] = [];
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const { nx, nz } = frame(run, deck);
    for (let pct = 0; pct <= 100; pct += 10) {
      const x = run.ax + (run.bx - run.ax) * (pct / 100);
      const z = run.az + (run.bz - run.az) * (pct / 100);
      const y = collision.groundAt(x, z, 12).y;
      expect(y, JSON.stringify({ i, pct, y })).toBeGreaterThan(3.5);
      for (const side of [-1, 1]) {
        const yaw = Math.atan2(nx * side, nz * side);
        for (const step of STEPS) {
          const result = walk(collision, runs, x, z, yaw, step, run.hw + 1.2);
          if (result.fell || result.inside) {
            fails.push(JSON.stringify({
              i, pct, side, step,
              fell: result.fell, inside: result.inside,
              x: +result.x.toFixed(2), y: +result.y.toFixed(2), z: +result.z.toFixed(2),
            }));
          }
        }
      }
    }
  }
  expect(fails, fails.slice(0, 8).join('\n')).toEqual([]);

  const half = runs[0].hw - RADIUS;
  for (const arm of [0, 3]) {
    const path = [runs[arm], runs[arm + 1], runs[arm + 2], runs[6]];
    for (const reverse of [false, true]) {
      for (const side of [-half, 0, half]) {
        for (const run of reverse ? [...path].reverse() : path) {
          const { nx, nz, len } = frame(run, deck);
          const x0 = (reverse ? run.bx : run.ax) + nx * side;
          const z0 = (reverse ? run.bz : run.az) + nz * side;
          const tx = (reverse ? run.ax : run.bx) + nx * side;
          const tz = (reverse ? run.az : run.bz) + nz * side;
          const yaw = Math.atan2(tx - x0, tz - z0);
          const result = walk(collision, runs, x0, z0, yaw, 0.1, len + 0.4);
          const left = Math.hypot(result.x - tx, result.z - tz);
          expect(result.fell || result.inside, JSON.stringify({ arm, reverse, side, run: run.ax, result })).toBe(false);
          expect(left, JSON.stringify({ arm, reverse, side, left, result })).toBeLessThan(0.45);
        }
      }
    }
  }

  const tile = decodeTile(read('world/t_-2_0.bin'));
  const paths = charlesPedestrianPaths('-2,0', tile.roads, runs);
  for (const id of [93486560, 494691191, 494691190, 93484478, 494691189, 494691188, 93484357]) {
    const road = paths.find((r) => r.id === id)!;
    const [ax, az, bx, bz] = road.p;
    for (const reverse of [false, true]) {
      const x0 = reverse ? bx : ax, z0 = reverse ? bz : az;
      const tx = reverse ? ax : bx, tz = reverse ? az : bz;
      const yaw = Math.atan2(tx - x0, tz - z0);
      const result = walk(collision, runs, x0, z0, yaw, 0.1, Math.hypot(tx - x0, tz - z0) + 0.3);
      const left = Math.hypot(result.x - tx, result.z - tz);
      expect(result.fell || result.inside, JSON.stringify({ id, reverse, result })).toBe(false);
      expect(left, JSON.stringify({ id, reverse, left, result })).toBeLessThan(0.45);
    }
  }

  const along = (run: StairRun, f: number, o: number) => {
    const dx = run.bx - run.ax, dz = run.bz - run.az, len = Math.hypot(dx, dz) || 1;
    return [run.ax + dx * f - (dz / len) * o, run.az + dz * f + (dx / len) * o] as [number, number];
  };
  const follow = (points: [number, number][], step: number, y0: number) => {
    let [x, z] = points[0];
    let y = collision.groundAt(x, z, y0 + 0.5).y;
    let drop = 0, i = 1, n = 0;
    while (i < points.length && n++ < 3000) {
      const dx = points[i][0] - x, dz = points[i][1] - z, d = Math.hypot(dx, dz);
      if (d < Math.max(0.15, step)) { i++; continue; }
      x += (dx / d) * step;
      z += (dz / d) * step;
      const hit = collision.resolve(x, z, RADIUS, y);
      x = hit.x;
      z = hit.z;
      const next = collision.groundAt(x, z, y + 0.4).y;
      drop = Math.max(drop, y - next);
      y = next;
    }
    return { reached: i >= points.length, drop, x, y, z, n };
  };
  const bridgeEnd: [number, number] = [
    runs[6].bx + (runs[6].bx - runs[6].ax) * 0.6,
    runs[6].bz + (runs[6].bz - runs[6].az) * 0.6,
  ];
  for (const [name, lower, landing, upper] of [['zapad', 0, 1, 2], ['vychod', 3, 4, 5]] as const) {
    for (const offset of [-0.8, 0, 0.8]) {
      for (const step of [0.05, 0.16, 0.28]) {
        const path: [number, number][] = [
          along(runs[lower], 0.02, offset),
          along(runs[lower], 0.98, offset),
          [runs[landing].ax, runs[landing].az],
          [runs[landing].bx, runs[landing].bz],
          along(runs[upper], 0.1, offset),
          along(runs[upper], 0.95, offset),
          [runs[6].ax, runs[6].az],
          [runs[6].bx, runs[6].bz],
          bridgeEnd,
        ];
        for (const reverse of [false, true]) {
          const result = follow(reverse ? [...path].reverse() : path, step, reverse ? runs[6].hb : runs[0].ha);
          expect(result.reached, JSON.stringify({ name, offset, step, reverse, result })).toBe(true);
          expect(result.drop, JSON.stringify({ name, offset, step, reverse, result })).toBeLessThanOrEqual(0.45);
        }
      }
    }
  }
  {
    const result = follow([
      along(runs[2], 0.5, 0),
      along(runs[2], 1, 0),
      along(runs[5], 0.5, 0),
    ], 0.1, 9.5);
    expect(result.reached, JSON.stringify(result)).toBe(true);
    expect(result.drop, JSON.stringify(result)).toBeLessThanOrEqual(0.45);
  }
  for (const x of [-908, -904, -900, -896, -892]) {
    const result = follow([[x, 90], [x + 3.5, 76]], 0.1, 3.9);
    expect(result.drop, JSON.stringify({ x, result })).toBeLessThanOrEqual(0.45);
  }

  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const falls: string[] = [];
  for (let k = 0; k < 4000; k++) {
    const i = Math.floor(rnd() * 7), run = runs[i], f = rnd();
    const [sx, sz] = along(run, f, (rnd() - 0.5) * 1.6);
    let x = sx, z = sz;
    let y = collision.groundAt(x, z, run.ha + (run.hb - run.ha) * f + 0.5).y;
    let yaw = rnd() * 6.283;
    const step = 0.05 + rnd() * 0.23;
    for (let n = 0; n < 200; n++) {
      if (rnd() < 0.05) yaw = rnd() * 6.283;
      x += Math.sin(yaw) * step;
      z += Math.cos(yaw) * step;
      const hit = collision.resolve(x, z, RADIUS, y);
      x = hit.x;
      z = hit.z;
      const next = collision.groundAt(x, z, y + 0.4).y;
      if (y - next > 0.6) {
        falls.push(JSON.stringify({ i, drop: +(y - next).toFixed(2), x: +x.toFixed(2), z: +z.toFixed(2), y: +y.toFixed(2) }));
        break;
      }
      y = next;
    }
  }
  expect(falls, falls.slice(0, 8).join('\n')).toEqual([]);
}, 30000);
