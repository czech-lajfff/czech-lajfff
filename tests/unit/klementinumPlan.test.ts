import { describe, expect, it } from 'vitest';
import { KLEMENTINUM_HALL, KLEMENTINUM_TOUR_PRICE, klementinumTourHours, klementinumTourOpen } from '../../src/interiors/klementinumPlan';

describe('prohlídky Barokní knihovny Klementina', () => {
  it('používá vnitřní rozměry klenutého sálu a plné vstupné aktuálního ceníku', () => {
    expect(KLEMENTINUM_HALL).toEqual({ length: 39, width: 9.4, springHeight: 8.3, crownHeight: 9.6 });
    expect(KLEMENTINUM_TOUR_PRICE).toBe(380);
  });

  it('nabízí vstup každý den jen v denní otevírací době a dodrží zveřejněné sváteční hodiny 2026/27', () => {
    expect(klementinumTourHours({ y: 2026, m: 6, d: 10 })).toEqual({ open: 8, close: 21 });
    expect(klementinumTourHours({ y: 2026, m: 12, d: 24 })).toEqual({ open: 8, close: 15 });
    expect(klementinumTourHours({ y: 2026, m: 12, d: 25 })).toEqual({ open: 11, close: 21 });
    expect(klementinumTourHours({ y: 2026, m: 12, d: 31 })).toEqual({ open: 8, close: 16 });
    expect(klementinumTourHours({ y: 2027, m: 1, d: 1 })).toEqual({ open: 11, close: 21 });
    expect(klementinumTourHours({ y: 2027, m: 1, d: 2 })).toEqual({ open: 8, close: 21 });
    expect(klementinumTourOpen({ y: 2026, m: 6, d: 10 }, 7.99)).toBe(false);
    expect(klementinumTourOpen({ y: 2026, m: 6, d: 10 }, 8)).toBe(true);
    expect(klementinumTourOpen({ y: 2026, m: 6, d: 10 }, 20.99)).toBe(true);
    expect(klementinumTourOpen({ y: 2026, m: 6, d: 10 }, 21)).toBe(false);
    expect(klementinumTourOpen({ y: 2026, m: 12, d: 25 }, 10.99)).toBe(false);
    expect(klementinumTourOpen({ y: 2026, m: 12, d: 25 }, 11)).toBe(true);
  });
});
