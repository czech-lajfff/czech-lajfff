import { describe, expect, it } from 'vitest';
import { calendarDay, hotelClass, quote } from '../../src/activities/lodgingLogic';

describe('hotelová třída', () => {
  it('přebírá přesnou hvězdičkovou značku z OSM a interval nechává jako odhad', () => {
    expect(hotelClass(123, 5, 6000, 6000, [10, 10])).toEqual({ stars: 5, source: 'osm' });
    expect(hotelClass(123, 2.5, 0, 0, [100, 100]).source).toBe('estimate');
  });

  it('stejná noc má cenu podle skutečné nebo odhadnuté hotelové třídy', () => {
    const day = calendarDay(2026, 4, 1);
    expect(quote({ id: 123, kind: 'hotel', stars: 5 }, day, 1).room)
      .toBeGreaterThan(quote({ id: 123, kind: 'hotel', stars: 2 }, day, 1).room);
  });

  it('stabilní odhad reaguje na polohu i velikost budovy', () => {
    const sample = Array.from({ length: 10_000 }, (_, i) => i + 1).find(id => {
      const central = hotelClass(id, undefined, 0, 0, [80, 80]).stars;
      const peripheral = hotelClass(id, undefined, 6000, 0, [10, 10]).stars;
      return central > peripheral;
    });
    expect(sample).toBeDefined();
    expect(hotelClass(sample!, undefined, 0, 0, [80, 80]).stars)
      .toBeGreaterThan(hotelClass(sample!, undefined, 6000, 0, [10, 10]).stars);
    expect(hotelClass(sample!, undefined, 0, 0, [80, 80])).toEqual(hotelClass(sample!, undefined, 0, 0, [80, 80]));
  });

});
