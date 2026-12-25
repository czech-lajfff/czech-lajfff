import { expect, it } from 'vitest';
import { gardenOpen } from '../../src/world/gardenHours';
import { GameTime } from '../../src/core/GameTime';

it.each([
  [3, 31, 12, false], [4, 1, 6.99, false], [4, 1, 7, true], [4, 1, 19, false],
  [4, 3, 8, false], [4, 6, 8, false], [5, 8, 7, true], [6, 13, 8, false], [6, 13, 9, true],
  [9, 28, 8, false], [10, 31, 16.99, true], [10, 31, 17, false], [11, 1, 12, false],
] as const)('2026: %i/%i v %f → %s', (m, d, h, want) => {
  const t = new GameTime(h * 3600);
  t.setDate(2026, m, d);
  expect(gardenOpen(t.today, t.hours)).toBe(want);
});
