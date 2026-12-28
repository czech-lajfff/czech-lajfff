import { describe, expect, it } from 'vitest';
import { Collision, type Seg } from '../../src/world/Collision';

const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };

/** Nejbližší zásah bez mřížky: všechny zdi, stejný průsečík jako `rayDistance3d`. */
function brute(segs: readonly Seg[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  let best = Infinity;
  for (const s of segs) {
    const ex = s.bx - s.ax, ez = s.bz - s.az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((s.ax - x0) * ez - (s.az - z0) * ex) / den, u = ((s.ax - x0) * dz - (s.az - z0) * dx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) continue;
    const y = y0 + dy * t;
    if (y >= s.base && y <= s.top) best = Math.min(best, t * Math.hypot(dx, dy, dz));
  }
  return best === Infinity ? null : best;
}

describe('paprsek kamery', () => {
  it('najde totéž co průchod všemi zdmi, krátký i dlouhý a přes hranice buněk', () => {
    let seed = 1;
    const random = (from: number, to: number) => from + (to - from) * ((seed = seed * 16807 % 2147483647) / 2147483647);
    // celé násobky 8 m padají i přesně na hranice buněk mřížky
    const at = () => random(0, 1) < 0.25 ? Math.round(random(-8, 8)) * 8 : random(-64, 64);
    const segs: Seg[] = Array.from({ length: 300 }, () => {
      const ax = at(), az = at();
      return { ax, az, bx: ax + random(-20, 20), bz: random(0, 1) < 0.3 ? az : az + random(-20, 20), base: random(0, 2), top: random(3, 12), id: -1 };
    });
    const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    collision.addSegs('zdi', segs);
    let hits = 0;
    for (let i = 0; i < 4000; i++) {
      const x0 = at(), z0 = at(), y0 = random(0, 6), reach = i % 4 ? 9 : 90;
      const x1 = x0 + random(-reach, reach), z1 = z0 + random(-reach, reach), y1 = random(0, 6);
      const expected = brute(segs, x0, y0, z0, x1, y1, z1), got = collision.rayDistance3d(x0, y0, z0, x1, y1, z1);
      if (expected === null) expect(got).toBeNull(); else { expect(got).toBeCloseTo(expected, 9); hits++; }
    }
    expect(hits).toBeGreaterThan(500);
  });
});
