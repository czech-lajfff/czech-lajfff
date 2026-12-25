import { expect, it } from 'vitest';
import { fireRating } from './fireRating';

const clean = { seconds: 600, driveSeconds: 150, meters: 1500, water: 400, impacts: 0 };

it('hvězdy závisí na dojezdu, jízdě a vodě, mzda jen na odpracovaném čase', () => {
  expect(fireRating(clean)).toMatchObject({ stars: 5, pay: 57 });
  expect(fireRating({ ...clean, driveSeconds: 400 }).stars).toBe(4);
  expect(fireRating({ ...clean, impacts: 9 }).stars).toBe(3);
  expect(fireRating({ ...clean, water: 3900, impacts: 9, driveSeconds: 900 })).toMatchObject({ stars: 1, pay: 57 });
  expect(fireRating({ ...clean, seconds: 1e9 }).pay).toBe(339);
  expect(fireRating({ ...clean, seconds: Number.NaN }).pay).toBe(0);
});
