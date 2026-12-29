import { expect, it } from 'vitest';
import { miniMeters, stepMiniZoom } from './miniZoom';

it('klávesy zastaví na kraji, dotyk postupně projde všechny stupně', () => {
  expect(stepMiniZoom(1, 'in')).toBe(1);
  expect(stepMiniZoom(-1, 'out')).toBe(-1);
  expect(([0, 1, -1] as const).map(n => stepMiniZoom(n, 'cycle'))).toEqual([1, -1, 0]);
  expect(stepMiniZoom(1, 'out')).toBe(0);
  expect(stepMiniZoom(-1, 'in')).toBe(0);
});

it('při rychlé jízdě se každý výřez rozšíří nejvýš o 500 m', () => {
  for (const n of [-1, 0, 1] as const) {
    const width = miniMeters(n, 0);
    expect(width).toBe([400, 260, 160][n + 1]);
    expect(miniMeters(n, 10)).toBe(width + 140);
    expect(miniMeters(n, 100)).toBe(width + 500);
  }
});
