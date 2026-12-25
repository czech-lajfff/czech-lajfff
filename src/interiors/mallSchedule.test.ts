import { describe, expect, it } from 'vitest';
import { isOpenAt } from '../attractions/calendar';
import { passageHours } from './mallOpening';
import { mallChristmas, mallHours, mallVisitors } from './mallSchedule';

const d = (m: number, d: number, y = 2026) => ({ y, m, d });
describe('obchodní centrum: pražský kalendář', () => {
  it('běžně otvírá denně v 9 a zavírá přesně ve 21', () => {
    for (const day of [d(6, 12), d(6, 13), d(6, 14)]) {
      const hours = mallHours(day);
      expect([8.999, 9, 20.999, 21].map(h => isOpenAt(hours, h))).toEqual([false, true, true, false]);
    }
  });
  it('zákonné svátky včetně pohyblivého pondělí, nikoli všechny dny pracovního klidu', () => {
    for (const day of [d(1, 1), d(4, 6), d(5, 8), d(9, 28), d(10, 28), d(12, 25), d(12, 26), d(3, 29, 2027)]) {
      expect(mallHours(day)).toBeNull();
    }
    for (const day of [d(4, 3), d(4, 5), d(5, 1), d(7, 5), d(7, 6), d(11, 17)]) {
      expect(mallHours(day)).toEqual({ open: 9, close: 21 });
    }
  });
  it('na Štědrý den končí v poledne, doložený Silvestr 2026 ve 14', () => {
    expect(isOpenAt(mallHours(d(12, 24)), 11 + 59 / 60)).toBe(true);
    expect(isOpenAt(mallHours(d(12, 24)), 12)).toBe(false);
    expect(mallHours(d(12, 31))).toEqual({ open: 9, close: 14 });
    expect(mallHours(d(12, 31, 2027))).toEqual({ open: 9, close: 21 });
  });
  it('adaptér zachovává vlastní výjimky a běžné hodiny pasáže', () => {
    for (const day of [d(6, 12), d(6, 13), d(12, 24), d(12, 25), d(12, 26), d(12, 31), d(1, 1, 2027), d(12, 31, 2027)]) {
      expect(passageHours(day)).toEqual(mallHours(day));
    }
  });
  it('hustota závisí na hodině a dni, dekorace jen v prosinci', () => {
    expect(mallVisitors(d(6, 13), 12)).toBeGreaterThan(mallVisitors(d(6, 12), 12));
    expect(mallVisitors(d(6, 12), 17)).toBeGreaterThan(mallVisitors(d(6, 12), 9));
    expect(mallVisitors(d(12, 25), 12)).toBe(0);
    expect([d(11, 30), d(12, 1), d(12, 31), d(1, 1)].map(mallChristmas)).toEqual([false, true, true, false]);
  });
});
