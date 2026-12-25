import { expect, it } from 'vitest';
import { facadeFirePlan } from './facade';

const building = {
  id: 77,
  p: new Float64Array([-6, -5, 6, -5, 6, 5, -6, 5]),
  h: 12.5,
  t: 'residential',
  roof: 'flat',
};

it('plán požáru vybírá průčelí k příjezdu a středy oken stejné mřížky jako fasáda', () => {
  const plan = facadeFirePlan(building, 2, 14.5, { x: 0, z: -15 });
  expect(plan).not.toBeNull();
  expect(plan?.buildingId).toBe(77);
  expect(plan?.normal.x).toBeCloseTo(0);
  expect(plan?.normal.z).toBeCloseTo(-1);
  expect(plan?.approach.x).toBeCloseTo(0);
  expect(plan?.approach.z).toBeCloseTo(-13);
  expect(plan?.windows).toHaveLength(2);
  expect(plan?.windows.map(({ x }) => x)).toEqual([-1.5, 1.5]);
  expect(plan?.windows.every(({ y }) => y > 2 + 3.3 && y < 14.5)).toBe(true);
  expect(facadeFirePlan(building, 2, 14.5, { x: 0, z: -15 })).toEqual(plan);
});

it('neplánuje požár pro nízkou, zapuštěnou ani účelovou budovu', () => {
  expect(facadeFirePlan({ ...building, h: 5 }, 2, 7, { x: 0, z: -15 })).toBeNull();
  expect(facadeFirePlan({ ...building, minH: 2 }, 2, 14.5, { x: 0, z: -15 })).toBeNull();
  expect(facadeFirePlan({ ...building, t: 'industrial' }, 2, 14.5, { x: 0, z: -15 })).toBeNull();
});
