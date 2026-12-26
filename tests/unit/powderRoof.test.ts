import { expect, it } from 'vitest';
import { DORMERS, EAVES, RIDGE, WALK_TOP, Y, roofSideX } from '../../src/world/powderPlan';

it('Prašná brána má okap, hřeben a špičky břidlice podle listu IPR Praha 6-1', () => {
  expect(Y.eaves).toBeCloseTo(37.41, 2);
  expect(Y.ridge - Y.eaves).toBeCloseTo(17.91, 1);
  expect(Y.cone).toBeCloseTo(44.33, 2);
  expect(Y.vane).toBe(60.6);
  expect(Y.ball).toBe(47.5);
  expect(RIDGE).toEqual({ x0: 0.79, z0: -2.23, x1: 0.94, z1: 2.43 });
  expect(EAVES).toHaveLength(8);
  for (const side of [-1, 1]) {
    const bottom = roofSideX(side, Y.eaves), top = roofSideX(side, Y.ridge);
    expect(bottom).toBeCloseTo(side < 0 ? -4.22 : 5.155, 3);
    expect(top).toBeCloseTo(0.865, 3);
    const slope = Math.atan2(Y.ridge - Y.eaves, Math.abs(bottom - top)) * 180 / Math.PI;
    expect(slope).toBeCloseTo(side < 0 ? 74.15 : 76.53, 1);
    for (const y of DORMERS) {
      expect(side * (roofSideX(side, y) - top)).toBeGreaterThan(0);
      expect(side * (bottom - roofSideX(side, y))).toBeGreaterThan(0);
    }
  }
});

it('plášť navazuje na horní líc ochozu a v dálce začíná střecha přímo na něm', () => {
  expect(WALK_TOP.medium).toBeCloseTo(35.5, 3);
  expect(WALK_TOP.ultra).toBeCloseTo(35.45, 3);
  expect(WALK_TOP.distant).toBe(Y.eaves);
});
