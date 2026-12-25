import { expect, it } from 'vitest';
import { VENUES, venueStatus } from '../../src/attractions/calendar';

it('Florenc je po rekonstrukci zdarma, ve čtvrtek zavírá později i v zimě', () => {
  expect(VENUES.florenc.price).toBe(0);
  expect(VENUES.florenc.hours({ y: 2025, m: 12, d: 5 })).toBeNull();
  expect(VENUES.florenc.hours({ y: 2025, m: 12, d: 6 })).toEqual({ open: 10, close: 18 });
  const day = { y: 2026, m: 12, d: 10 };
  expect(venueStatus('florenc', day, 19.99).open).toBe(true);
  expect(venueStatus('florenc', day, 20).open).toBe(false);
  expect(VENUES.florenc.hours({ ...day, d: 14 })).toBeNull();
  expect(VENUES.florenc.hours({ ...day, d: 24 })).toBeNull();
  expect(VENUES.florenc.hours({ ...day, d: 25 })).toBeNull();
  expect(VENUES.florenc.hours({ ...day, d: 26 })).toBeNull();
  expect(VENUES.florenc.hours({ ...day, d: 31 })).toEqual({ open: 10, close: 14 });
  expect(VENUES.florenc.hours({ y: 2027, m: 1, d: 1 })).toEqual({ open: 10, close: 18 });
});

it('Veletržní palác: první neděle zdarma, další za plnou cenu; sváteční výjimky jsou datované', () => {
  const p = VENUES.veletrzni, day = { y: 2026, m: 12, d: 6 };
  expect(p.priceAt!(day, 10)).toBe(0);
  expect(p.priceAt!({ ...day, d: 13 }, 10)).toBe(250);
  expect(p.priceAt!({ ...day, m: 10, d: 28 }, 10)).toBe(0);
  expect(p.hours({ ...day, d: 24 })).toBeNull();
  expect(p.hours({ ...day, d: 31 })).toEqual({ open: 10, close: 16 });
  expect(p.hours({ y: 2027, m: 1, d: 1 })).toBeNull();
  expect(p.hours({ y: 2026, m: 6, d: 15 })).toBeNull();
});
