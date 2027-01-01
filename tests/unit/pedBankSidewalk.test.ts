import { describe, expect, it } from 'vitest';
import { walkers } from './support/pedWorld';

// Nábřeží Edvarda Beneše pod Letnou: odvozený chodník na straně svahu lezl o 6 m výš a chodcům skákala výška.
describe('chodník ulice pod svahem', () => {
  it('nevede svahem vysoko nad ulicí a jinde zůstává', async () => {
    const { peds, sources, ctx } = await walkers(-466, -665);
    const terrain = (ctx as unknown as { terrain: { streetTop(id: number, x: number, z: number): number | undefined } }).terrain;
    let length = 0, above = 0;
    for (const source of sources.filter((s) => s.road?.id === 115721672)) for (const path of peds.build(source)) {
      if (!path.side) continue;
      length += path.len;
      for (let s = 0; s <= path.len; s += 0.25) {
        const p = peds.sample(path, s), street = terrain.streetTop(115721672, p.x, p.z);
        if (street !== undefined) above = Math.max(above, peds.groundY(path, p.x, p.z) - street);
      }
    }
    expect(length).toBeGreaterThan(50);
    expect(above).toBeLessThan(3);
  }, 120_000);
});
