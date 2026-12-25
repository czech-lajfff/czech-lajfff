import { describe, it, expect } from 'vitest';
import { nightlyRate, quote, calendarDay, checkout, DAY, keyValid, receptionOpen } from '../../src/activities/lodgingLogic';

const day = (m: number, d: number) => calendarDay(2026, m, d);
const p = { kind: 'hostel', id: 123 } as const;

describe('ubytování v pražském kalendáři', () => {
  it('účtuje jednotlivé noci i přes přelom roku a neúčtuje den příjezdu', () => {
    const start = day(12, 31), stay = quote(p, start, 2);
    expect(stay.total).toBe(nightlyRate('hostel', 2, start) + nightlyRate('hostel', 2, start + 1) + 100);
    expect(stay.fee).toBe(100);
    for (const n of [0, 8, 1.5, NaN]) expect(() => quote(p, start, n)).toThrow();
    expect(quote(p, start, 7).fee).toBe(350);
  });
  it('rozlišuje druh, třídu, léto, Vánoce a Silvestr', () => {
    const rates = [day(2, 4), day(7, 8), day(12, 24), day(12, 31)].map(d => nightlyRate('hotel', 3, d));
    expect(rates).toEqual([...new Set(rates)].sort((a,b) => a-b));
    expect(nightlyRate('hotel', 5, day(4,1))).toBeGreaterThan(nightlyRate('hotel', 2, day(4,1)));
    expect(nightlyRate('guest_house', 3, day(4,1))).toBeLessThan(nightlyRate('botel', 3, day(4,1)));
  });
  it('přijímá od 14 do 23 hodin, klíč končí v 10:00 i přes změnu měsíce', () => {
    expect([13.99,14,22.99,23].map(h => receptionOpen(h * 3600))).toEqual([false,true,true,false]);
    const until = checkout(day(10,31), 1);
    expect(until).toBe(day(11,1)*DAY + 36000);
    expect(keyValid(until - 1, until)).toBe(true);
    expect(keyValid(until, until)).toBe(false);
  });
  it('obsazenost se opakuje a pro delší pobyt musí být volné všechny noci', () => {
    const start = day(3,1), availability = (i: number) => quote(p, start+i, 1).available;
    const month = Array.from({length: 31}, (_,i) => availability(i));
    expect(new Set(month).size).toBe(2);
    month.forEach((v,i) => {
      expect(availability(i)).toBe(v);
      expect(quote(p,start+i,2).available).toBe(v && availability(i+1));
    });
  });
});
