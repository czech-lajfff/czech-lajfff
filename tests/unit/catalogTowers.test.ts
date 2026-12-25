import { expect, it } from 'vitest';
import { towerDesk } from '../../src/attractions/catalogTowers';

it('Jindřišská věž prodává za 190 Kč i v zimě a v pondělí', () => {
  const check = (hour: number) => towerDesk('jindrisska', { y: 2026, m: 1, d: 5 }, hour);
  expect(check(10)).toEqual({ fee: 190, open: true });
  expect(check(9.99)?.open).toBe(false);
  expect(check(19)?.open).toBe(false);
});
it('Radnice: sezóna, Velikonoční pondělí, pauza a konec prodeje', () => {
  const check = (m: number, d: number, hour = 10) => towerDesk('novomestska', { y: 2026, m, d }, hour);
  expect(check(3, 19)?.open).toBe(false);
  expect(check(3, 20)).toEqual({ fee: 100, open: true });
  expect(check(3, 23)?.open).toBe(false);
  expect(check(4, 6)?.open).toBe(true);
  expect(check(12, 13, 12)?.open).toBe(false);
  expect(check(12, 13, 12.5)?.open).toBe(true);
  expect(check(12, 13, 17.49)?.open).toBe(true);
  expect(check(12, 13, 17.5)?.open).toBe(false);
  expect(check(12, 15)?.open).toBe(false);
});
