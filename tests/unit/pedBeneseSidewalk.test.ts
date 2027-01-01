// Chodník nábřeží Edvarda Beneše (141493852) na skutečných datech: přes něj vede vysoký hrb dlažby nábřeží.
import { expect, it } from 'vitest';
import { walkers } from './support/pedWorld';

it('trasa chodníku nevede přes schod u hrbu dlažby nábřeží a po obou stranách zůstává', async () => {
  const { peds, sources } = await walkers(320, -848);
  const paths = sources.filter((s) => s.road?.id === 141493852).flatMap((s) => peds.build(s));
  let before = 0, after = 0, step = 0;
  for (const path of paths) {
    let prev: number | undefined;
    for (let u = 0; u <= path.len; u += 0.25) {
      const p = peds.sample(path, u);
      if (p.x < 270 || p.x > 350) { prev = undefined; continue; }
      if (p.x < 290) before++; else if (p.x > 334) after++;
      const y = peds.groundY(path, p.x, p.z);
      if (prev !== undefined) step = Math.max(step, Math.abs(y - prev));
      prev = y;
    }
  }
  expect(step).toBeLessThan(0.35);
  expect(before).toBeGreaterThan(20);
  expect(after).toBeGreaterThan(20);
}, 120000);
