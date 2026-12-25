import { expect, it } from 'vitest';
import { nearestFlock } from '../../src/city/corvidSites';
import { faunaCalendar } from '../../src/city/faunaCalendar';

const winterFlock = (month: number, day: number, hour: number, elevation: number, rain = 0) => {
  const { corvidFeeding: feeding, corvidFlying: flying } = faunaCalendar({
    month, day, hour, elevation, rain, snow: 0, wind: 0, temp: 0,
  });
  return { feeding, flying };
};

it('zimní hosté nastupují během října a mizí v březnu', () => {
  const noon = (m: number, d: number) => winterFlock(m, d, 12, 18).feeding;
  expect(noon(9, 1)).toBe(0);
  expect(noon(9, 17)).toBeGreaterThan(0);
  expect(noon(0, 15)).toBe(1);
  expect(noon(2, 31)).toBe(0);
  expect(noon(5, 15)).toBe(0);
});
it('návrat před západem, nikoli ráno ani za tmy', () => {
  expect(winterFlock(0,15,8,2)).toEqual({ feeding: 1, flying: 0 });
  expect(winterFlock(0,15,16,2)).toEqual({ feeding: 0, flying: 1 });
  expect(winterFlock(0,15,23,-30)).toEqual({ feeding: 0, flying: 0 });
});

it('nepřízeň počasí tlumí krmení i přelet', () => {
  expect(winterFlock(0, 15, 12, 18, 1).feeding).toBeLessThan(1);
  expect(winterFlock(0, 15, 16, 2, 1).flying).toBeLessThan(1);
});

it('skupina pokračuje k nocovišti a nezávisí na poloze pozorovatele v doslechu', () => {
  const at = nearestFlock(20, 600, 719);
  expect(nearestFlock(20, at + 145, 719)).toBe(at);
  expect(nearestFlock(21, at, 719)).toBe(at + 8);
  expect(nearestFlock(20, at + 420, 719)).toBe(at + 420);
});
