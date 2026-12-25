import { expect, it } from 'vitest';
import { parkingAfterExclusions } from '../../src/city/CityLife';

it('po opětovném načtení dlaždice použije stávající výluky souseda', () => {
  const base = Float32Array.of(500, 3, 0, 510, 3, 0);
  const exclusions = new Map([['0,0', new Set(['5000,30'])]]);
  expect(Array.from(parkingAfterExclusions('1,0', base, exclusions)!)).toEqual([510, 3, 0]);
  expect(Array.from(parkingAfterExclusions('1,0', base.slice(), exclusions)!)).toEqual([510, 3, 0]);
});
