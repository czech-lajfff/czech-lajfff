import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';

describe('rayDistance s `enough`', () => {
  it('dřívější návrat neodpoví jinak na otázku, jestli něco stojí blíž', () => {
    // paprsky přes mřížku zdí: porovnání s plným průchodem
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0 };
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
    c.addSegs('t', Array.from({ length: 150 }, (_, i) => {
      const x = rnd() * 800 - 400, z = rnd() * 800 - 400;
      return { ax: x, az: z, bx: x + rnd() * 30 - 15, bz: z + rnd() * 30 - 15, base: 0, top: rnd() * 20, id: i };
    }));
    let hits = 0;
    for (let i = 0; i < 500; i++) {
      const x = rnd() * 800 - 400, z = rnd() * 800 - 400, tx = rnd() * 800 - 400, tz = rnd() * 800 - 400, y = rnd() * 12;
      const reach = Math.hypot(tx - x, tz - z) - 0.01, full = c.rayDistance(x, z, tx, tz, y);
      expect(c.rayDistance(x, z, tx, tz, y, false, y, reach) < reach).toBe(full < reach);
      if (full < reach) hits++;
    }
    expect(hits).toBeGreaterThan(50);
  });
});
