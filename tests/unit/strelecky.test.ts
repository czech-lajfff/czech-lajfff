import { expect, it } from 'vitest';
import { isOpenAt, VENUES } from '../../src/attractions/calendar';

it.each([[3, 20], [4, 23], [10, 23], [11, 20]])('Střelecký ostrov: měsíc %i, zavření v %i', (m, close) => {
  const venue = VENUES.strelecky, hours = venue.hours({ y: 2026, m, d: 1 });
  expect(venue.price).toBe(0);
  expect([5.99, 6, close - 0.01, close].map(h => isOpenAt(hours, h))).toEqual([false, true, true, false]);
});
