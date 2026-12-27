import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { nearestOnDeck } from '../../src/world/charlesLayout';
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
  return { bridges, collision: new Collision(terrain, bridges) };
}

function walk(
  collision: Collision,
  x: number,
  z: number,
  yaw: number,
  step: number,
  reach: number,
) {
  let y = collision.groundAt(x, z, 12).y;
  const y0 = y;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const n = Math.ceil(reach / step);
  for (let i = 0; i < n; i++) {
    x += dx * step;
    z += dz * step;
    const hit = collision.resolve(x, z, RADIUS, y);
    x = hit.x;
    z = hit.z;
    const next = collision.groundAt(x, z, y + 0.4).y;
    if (y - next > 0.45) return { fell: true, x, y: next, z, y0 };
    y = next;
  }
  return { fell: false, x, y, z, y0 };
}

it('Roh zídky Karlova mostu a stěny schodů na Kampu hráče neshodí', () => {
  const { bridges, collision } = loadWorld();
  const runs = bridges.kampaStairs;
  expect(runs).toHaveLength(7);

  const parapets = bridges.deckGuards.filter((s) => {
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    return Math.hypot(mx + 899, mz - 78) < 12;
  });
  expect(parapets.length).toBeGreaterThanOrEqual(2);

  const openingEnds = parapets.flatMap((s) => [
    { x: s.ax, z: s.az },
    { x: s.bx, z: s.bz },
  ]).filter((p) => Math.hypot(p.x + 899.1, p.z - 77.9) < 2.2);
  expect(openingEnds.length).toBeGreaterThanOrEqual(2);

  const eastEnd = openingEnds.reduce((a, b) => (a.x > b.x ? a : b));
  const westEnd = openingEnds.reduce((a, b) => (a.x < b.x ? a : b));

  const stairWalls = bridges.walls.filter((s) => {
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    return Math.hypot(mx + 899, mz - 78.5) < 12 && Math.hypot(s.bx - s.ax, s.bz - s.az) > 8;
  });
  expect(stairWalls.length).toBeGreaterThanOrEqual(2);

  const nearestWallEnd = (p: { x: number; z: number }) => {
    let best = { x: 0, z: 0, d: Infinity };
    for (const s of stairWalls) {
      for (const q of [{ x: s.ax, z: s.az }, { x: s.bx, z: s.bz }]) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < best.d) best = { ...q, d };
      }
    }
    return best;
  };

  const corners = [
    { name: 'východ', parapet: eastEnd, stair: nearestWallEnd(eastEnd) },
    { name: 'západ', parapet: westEnd, stair: nearestWallEnd(westEnd) },
  ];

  const starts = [
    { name: 'východ most', x: -897.15, z: 77.55, tx: (eastEnd.x + corners[0].stair.x) / 2, tz: (eastEnd.z + corners[0].stair.z) / 2, reach: 5 },
    { name: 'východ schody', x: -898.6, z: 78.7, tx: -897.5, tz: 78.4, reach: 4 },
    { name: 'západ most', x: -900.3, z: 77.0, tx: -900.56, tz: 77.87, reach: 3.8 },
    { name: 'západ schody', x: -900.6, z: 77.9, tx: -902.2, tz: 78.4, reach: 5 },
  ];

  const falls: string[] = [];
  for (const start of starts) {
    const y = collision.groundAt(start.x, start.z, 12).y;
    expect(y, start.name).toBeGreaterThan(10.5);
    const base = Math.atan2(start.tx - start.x, start.tz - start.z);
    for (let ang = 2; ang <= 80; ang++) {
      for (const step of STEPS) {
        const yaw = base + ((ang - 41) * Math.PI) / 180;
        const result = walk(collision, start.x, start.z, yaw, step, start.reach);
        if (result.fell) {
          falls.push(JSON.stringify({
            start: start.name, ang, step,
            x: +result.x.toFixed(2), y: +result.y.toFixed(2), z: +result.z.toFixed(2),
          }));
        }
      }
    }
  }
  expect(falls, falls.slice(0, 8).join('\n')).toEqual([]);

  for (const c of corners) {
    const x = (c.parapet.x + c.stair.x) / 2, z = (c.parapet.z + c.stair.z) / 2;
    const y = collision.groundAt(x, z, 12).y;
    const hit = collision.resolve(x, z, RADIUS, y);
    expect(hit.hit, JSON.stringify({ x, z, hit })).toBe(true);
    expect(collision.groundAt(hit.x, hit.z, y + 0.4).y, JSON.stringify({ x, z, hit })).toBeGreaterThan(10.5);
  }

  const charles = bridges.named.find((line) => line.name === 'Karlův most')!;
  const deck = { pts: charles.pts, heights: charles.heights, hw: charles.hw };
  const drawn: { ax: number; az: number; bx: number; bz: number }[] = [];
  for (const s of parapets) drawn.push(s);
  for (const i of [2, 5]) {
    const r = runs[i];
    const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
    let nx = -uz, nz = ux;
    const hit = nearestOnDeck([deck], mx, mz);
    if (hit && nx * (mx - hit.px) + nz * (mz - hit.pz) < 0) { nx = -nx; nz = -nz; }
    const end = len - runs[6].hw;
    const o = -r.hw;
    drawn.push({
      ax: r.ax + nx * o, az: r.az + nz * o,
      bx: r.ax + ux * end + nx * o, bz: r.az + uz * end + nz * o,
    });
    drawn.push({
      ax: r.ax + ux * r.hw + nx * r.hw, az: r.az + uz * r.hw + nz * r.hw,
      bx: r.bx + nx * r.hw, bz: r.bz + nz * r.hw,
    });
  }
  {
    const pad = runs[6];
    const dx = pad.bx - pad.ax, dz = pad.bz - pad.az, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    for (const side of [-1, 1]) {
      drawn.push({
        ax: pad.ax + nx * pad.hw * side, az: pad.az + nz * pad.hw * side,
        bx: pad.bx + nx * pad.hw * side, bz: pad.bz + nz * pad.hw * side,
      });
    }
  }

  const distToDrawn = (x: number, z: number) => {
    let best = Infinity;
    for (const s of drawn) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1;
      let t = ((x - s.ax) * dx + (z - s.az) * dz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      best = Math.min(best, Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)));
    }
    return best;
  };

  const nearCollision = [...bridges.deckGuards, ...bridges.walls].filter((s) => {
    const mx = (s.ax + s.bx) / 2, mz = (s.az + s.bz) / 2;
    return Math.hypot(mx + 899, mz - 78) < 6;
  });
  for (const s of nearCollision) {
    const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    const n = Math.max(1, Math.ceil(len / 0.1));
    for (let k = 0; k <= n; k++) {
      const x = s.ax + ((s.bx - s.ax) * k) / n, z = s.az + ((s.bz - s.az) * k) / n;
      if (Math.hypot(x + 899, z - 78) > 4) continue;
      expect(distToDrawn(x, z), JSON.stringify({ x, z })).toBeLessThanOrEqual(0.3 + 1e-6);
    }
  }

  for (const i of [2, 5, 6]) {
    const r = runs[i];
    const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux;
    const half = r.hw - RADIUS;
    for (const reverse of [false, true]) {
      for (const side of [-half, 0, half]) {
        let x = (reverse ? r.bx : r.ax) + nx * side;
        let z = (reverse ? r.bz : r.az) + nz * side;
        let y = reverse ? r.hb : r.ha;
        const tx = (reverse ? r.ax : r.bx) + nx * side;
        const tz = (reverse ? r.az : r.bz) + nz * side;
        const yaw = Math.atan2(tx - x, tz - z);
        const result = walk(collision, x, z, yaw, 0.1, len + 0.4);
        const left = Math.hypot(result.x - tx, result.z - tz);
        expect(result.fell, JSON.stringify({ i, reverse, side, result })).toBe(false);
        expect(left, JSON.stringify({ i, reverse, side, left, result })).toBeLessThan(0.45);
      }
    }
  }
}, 30000);
