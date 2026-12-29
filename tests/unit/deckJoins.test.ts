import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { DECK_JOINS } from '../../src/world/deckJoins';
import { onUnderPath } from '../../src/world/underPaths';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
type Way = { id: number; p: ArrayLike<number>; w: number; t: string; bridge?: 1; tunnel?: 1 };
let bridges: Bridges, before: Bridges, terrain: Terrain, ways: Way[];
beforeAll(() => {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base); levelStreetGround(grid);
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  bridges = new Bridges(base, terrain);
  const joins = [...DECK_JOINS];
  DECK_JOINS.clear();
  before = new Bridges(base, terrain);
  for (const [id, join] of joins) DECK_JOINS.set(id, join);
  ways = base.bridges as Way[];
});

/** výšky desky po 0,5 m po ose úseku od konce u uzlu */
function fromNode(id: number): number[] {
  const way = ways.find((w) => w.id === id)!, [nx, nz] = DECK_JOINS.get(id)!;
  const pts = Array.from({ length: way.p.length / 2 }, (_, i) => [way.p[2 * i], way.p[2 * i + 1]]);
  if (Math.hypot(pts[0][0] - nx, pts[0][1] - nz) > 2) pts.reverse();
  const out: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], dx = pts[i][0] - ax, dz = pts[i][1] - az, len = Math.hypot(dx, dz);
    for (let t = 0; t < len; t += 0.5) out.push(bridges.deckAt(ax + dx * t / len, az + dz * t / len)!);
  }
  return out;
}

describe('sjezdy navazují na mostovku bez schodu', () => {
  for (const id of DECK_JOINS.keys()) it(`úsek ${id}`, () => {
    const heights = fromNode(id);
    for (let i = 1; i < Math.min(heights.length, 100); i++) expect(Math.abs(heights[i] - heights[i - 1])).toBeLessThan(0.5);
  });
});

/** silnice a cesty, které úsek kříží bez společného uzlu */
function crossings(way: Way): { id: number; x: number; z: number }[] {
  const tiles = new Set<string>();
  for (let i = 0; i < way.p.length; i += 2) for (const dx of [-60, 0, 60]) for (const dz of [-60, 0, 60])
    tiles.add(`${Math.floor((way.p[i] + dx) / 500)}_${Math.floor((way.p[i + 1] + dz) / 500)}`);
  const roads = [...tiles].flatMap((key) => decodeTile(read(`world/t_${key}.bin`)).roads as Way[]).filter((r) => !r.bridge && !r.tunnel);
  const nodes = (p: ArrayLike<number>) => Array.from({ length: p.length / 2 }, (_, i) => `${p[2 * i].toFixed(1)},${p[2 * i + 1].toFixed(1)}`);
  const own = new Set(nodes(way.p)), out: { id: number; x: number; z: number }[] = [];
  for (const road of roads) {
    if (nodes(road.p).some((n) => own.has(n))) continue;
    for (let j = 2; j < road.p.length; j += 2) for (let i = 2; i < way.p.length; i += 2) {
      const ax = way.p[i - 2], az = way.p[i - 1], rx = way.p[i] - ax, rz = way.p[i + 1] - az;
      const bx = road.p[j - 2], bz = road.p[j - 1], sx = road.p[j] - bx, sz = road.p[j + 1] - bz;
      const den = rx * sz - rz * sx;
      if (!den) continue;
      const t = ((bx - ax) * sz - (bz - az) * sx) / den, u = ((bx - ax) * rz - (bz - az) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push({ id: road.id, x: ax + rx * t, z: az + rz * t });
    }
  }
  return out;
}

describe('sjezdy nezahradí cesty pod sebou', () => {
  for (const id of DECK_JOINS.keys()) it(`úsek ${id}`, () => {
    for (const c of crossings(ways.find((w) => w.id === id)!)) {
      const was = before.deckAt(c.x, c.z)!, now = bridges.deckAt(c.x, c.z)!, ground = terrain.heightAt(c.x, c.z);
      // buď zůstane zhruba v úrovni (nejvýš obrubník), nebo se pod ní dá projet
      // vypsaná pěšina projde i pod nižší deskou (viz underPaths)
      expect(now - was < 0.3 || now - ground > 2.2 || (onUnderPath(c.x, c.z) && now - ground > 1.2), `cesta ${c.id} u ${c.x.toFixed(0)},${c.z.toFixed(0)}: terén ${ground.toFixed(2)}, deska ${was.toFixed(2)} → ${now.toFixed(2)}`).toBe(true);
    }
  });
});
