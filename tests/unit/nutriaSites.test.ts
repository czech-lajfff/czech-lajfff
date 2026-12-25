import { expect, it } from 'vitest';
import { toLocal } from '../../src/geo/proj';
import { findNutriaBankSites } from '../../src/city/nutriaSites';

it('finds the same shoreline point for the animal and its warning sign', () => {
  const [cx, z] = toLocal(50.0846, 14.4091);
  const sites = findNutriaBankSites((x, row) => Math.abs(row - z) < 0.1 && x >= cx + 10);
  expect(sites).toHaveLength(1);
  expect(sites[0].x).toBeCloseTo(cx + 9);
  expect(sites[0].z).toBeCloseTo(z);
  expect(sites[0].inlandX).toBe(-1);
});
