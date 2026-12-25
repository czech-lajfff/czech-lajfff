import { describe, expect, it } from 'vitest';
import {
  apartmentCodes, arrivalDay, breakfastAvailable, calendarDay, campingSeason, canEnterApartment, checkout,
  DAY, quote, nightlyRate, readStay, receptionOpen, stayActive, type Stay,
} from '../../src/activities/lodgingLogic';

const day = (m: number, d: number) => calendarDay(2026, m, d);
const h = (n: number) => n * 3600;

describe('jednotlivé druhy ubytování', () => {
  it('účtuje stan a osobu, noci mimo sezónu nelze rezervovat ani na konci delšího pobytu', () => {
    const p = { id: 3346715592, kind: 'camp_site' } as const;
    expect([day(4, 30), day(5, 1), day(9, 30), day(10, 1)].map(campingSeason)).toEqual([false, true, true, false]);
    expect(quote(p, day(5, 6), 1)).toMatchObject({ room: 320, fee: 50, total: 370, inSeason: true });
    expect(quote(p, day(7, 8), 1)).toMatchObject({ room: 370, fee: 50, total: 420 });
    expect(quote(p, day(9, 30), 2)).toMatchObject({ available: false, inSeason: false });
    expect(quote(p, day(9, 30), 1)).toMatchObject({ inSeason: true, until: day(10, 1) * DAY + h(10) });
    expect([12.99, 13, 16.99, 17].map(n => receptionOpen(h(n), p.kind))).toEqual([false, true, true, false]);
    expect(arrivalDay(day(9, 30), h(17), p.kind)).toBe(day(10, 1));
  });

  it('u apartmánu kód funguje od 15 do 11 i po zavření běžné recepce', () => {
    const start = day(5, 6);
    const s: Stay = { id: 6461391959, day: start, nights: 1, paid: true, kind: 'apartment' };
    expect(nightlyRate('apartment', 2, start)).toBe(1800);
    expect(arrivalDay(start, h(23.5), s.kind)).toBe(start);
    expect(canEnterApartment(s, start, h(14.99))).toBe(false);
    expect(canEnterApartment(s, start, h(15))).toBe(true);
    expect(canEnterApartment(s, start, h(23.99))).toBe(true);
    expect(canEnterApartment(s, start + 1, h(10.99))).toBe(true);
    expect(canEnterApartment(s, start + 1, h(11))).toBe(false);
    expect(canEnterApartment({ ...s, paid: false }, start, h(16))).toBe(false);
    const codes = apartmentCodes(s);
    expect(codes.every(code => /^\d{4}$/.test(code))).toBe(true);
    expect(new Set(codes).size).toBe(3);
    expect(apartmentCodes(readStay({ ...s, v: 2 })!)).toEqual(codes);
  });

  it('penzion podává snídani jednou za ráno a až po první noci', () => {
    const start = day(5, 6), s: Stay = { id: 12, day: start, nights: 3, paid: true, kind: 'guest_house' };
    expect([14.99, 15, 23].map(n => receptionOpen(h(n), s.kind))).toEqual([false, true, false]);
    expect(breakfastAvailable(s, start, h(8))).toBe(false);
    expect(breakfastAvailable(s, start + 1, h(6.99))).toBe(false);
    expect(breakfastAvailable(s, start + 1, h(7))).toBe(true);
    expect(breakfastAvailable(s, start + 1, h(10))).toBe(false);
    s.breakfastDay = start + 1;
    expect(breakfastAvailable(s, start + 1, h(9))).toBe(false);
    expect(breakfastAvailable(s, start + 2, h(9))).toBe(true);
    expect(readStay({ ...s, v: 2 })?.breakfastDay).toBe(start + 1);
  });

  it('migruje původní termín a klíč; nový save kontroluje druh, polohu i datum', () => {
    const legacy = { id: 12, day: day(7, 2), nights: 2, paid: true, inside: true };
    const migrated = readStay(legacy)!;
    expect(migrated).toMatchObject({ ...legacy, v: 2, kind: undefined, entrance: undefined });
    expect(stayActive(migrated, migrated.day + 2, h(9))).toBe(true);
    expect(checkout(migrated.day, migrated.nights, migrated.kind)).toBe((migrated.day + 2) * DAY + h(10));
    expect(readStay({ ...legacy, v: 2, kind: 'botel', entrance: { x: 1, z: 2 } })?.entrance).toEqual({ x: 1, z: 2 });
    expect(readStay({ ...legacy, v: 2, kind: 'botel', entrance: { x: Infinity, z: 2 } })?.entrance).toBeUndefined();
    expect(readStay({ ...legacy, v: 2, kind: 'hotel', hotelStars: 5 })?.hotelStars).toBe(5);
    expect(readStay({ ...legacy, v: 2, kind: 'hostel', hotelStars: 5 })?.hotelStars).toBeUndefined();
    expect(readStay({ ...legacy, v: 2, kind: 'hotel', hotelStars: 6 })?.hotelStars).toBeUndefined();
    expect(readStay({ ...legacy, v: 2, kind: 'flat' })?.kind).toBeUndefined();
    for (const raw of [null, { ...legacy, v: 3 }, { ...legacy, nights: 8 }, { ...legacy, day: NaN }]) {
      expect(readStay(raw)).toBeUndefined();
    }
  });
});
