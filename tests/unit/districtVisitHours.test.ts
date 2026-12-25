import { describe, expect, it } from 'vitest';
import { isOpenAt, VENUES } from '../../src/attractions/calendar';
import { celniceHours, savarinHours } from '../../src/attractions/districtVisitHours';
import { DISTRICT_DOORS } from '../../src/attractions/districtVisitSites';
import { LANDMARKS } from '../../src/data/landmarks';

const day = (d: number) => ({ y: 2026, m: 12, d });

describe('Návštěvy Savarinu a Staré celnice', () => {
  it('Savarin: denně od deseti, o vybraných svátcích kratší provoz', () => {
    expect(savarinHours(day(24))).toBeNull();
    for (const d of [25, 26, 31]) {
      expect(isOpenAt(savarinHours(day(d)), 15.99)).toBe(true);
      expect(isOpenAt(savarinHours(day(d)), 16)).toBe(false);
    }
    for (const d of [10, 13, 30]) {
      const hours = savarinHours(day(d));
      expect(isOpenAt(hours, 9.99)).toBe(false);
      expect(isOpenAt(hours, 10)).toBe(true);
      expect(isOpenAt(hours, 17.99)).toBe(true);
      expect(isOpenAt(hours, 18)).toBe(false);
    }
  });

  it('Celnice: v 19:30 zavírá pokladna, nikoli výstava', () => {
    expect(celniceHours(day(24))).toBeNull();
    const hours = celniceHours(day(10));
    expect(hours?.close).toBe(20);
    expect(isOpenAt(hours, 8.99)).toBe(false);
    expect(isOpenAt(hours, 9)).toBe(true);
    expect(isOpenAt(hours, 19.49)).toBe(true);
    expect(isOpenAt(hours, 19.5)).toBe(false);
  });

  it('fotopas hlavního nádraží je jediný a návštěvy jej nepřebírají', () => {
    expect(DISTRICT_DOORS.map(d => d.venue)).toEqual(['savarin', 'celnice']);
    expect(VENUES).not.toHaveProperty('hlavak');
    const matches = LANDMARKS.filter(lm => lm.id === 'hlavak');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ lat: 50.08310, lon: 14.43520, photo: 120 });
  });

  it('každý vchod má jediný fotocíl a ověřené základní vstupné', () => {
    expect(DISTRICT_DOORS.map(d => VENUES[d.venue].price)).toEqual([350, 390]);
    for (const { venue } of DISTRICT_DOORS) {
      const matches = LANDMARKS.filter(lm => lm.id === venue);
      expect(matches).toHaveLength(1);
      expect(matches[0].photo).toBeGreaterThan(0);
      expect(matches[0].interior).toBeUndefined();
    }
  });
});
