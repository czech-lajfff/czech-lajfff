import { describe, expect, it } from 'vitest';
import { tIn } from '../../src/i18n';
import {
  addCalendarYears, advanceDriverPoints, DriverPointsAccount, emptyDriverPoints,
  nextDriverPointDeduction, pointsForTrafficOffence, sanitizeDriverPoints,
} from '../../src/roads/driverPoints';

const at = (y: number, m: number, d: number, h = 12) => Date.UTC(y, m - 1, d, h) / 1000;

describe('české bodové hodnocení řidiče', () => {
  it('přiřazuje zákonné sazby jen rozpoznaným bodovaným jednáním', () => {
    expect([1, 2, 3, 4].map(band => pointsForTrafficOffence('speed', band))).toEqual([0, 2, 4, 6]);
    expect(pointsForTrafficOffence('red', 0)).toBe(6);
    expect(pointsForTrafficOffence('wrongWay', 0, 'residential', 50)).toBe(0);
    expect(pointsForTrafficOffence('wrongWay', 0, 'motorway_link', 50)).toBe(6);
    expect(pointsForTrafficOffence('wrongWay', 0, 'trunk', 80)).toBe(6);
    expect(pointsForTrafficOffence('wrongWay', 0, 'trunk', 50)).toBe(0);
    expect(pointsForTrafficOffence('sidewalk', 0)).toBe(0);
    expect(pointsForTrafficOffence('pedestrian', 0)).toBe(0);
  });

  it('používá kalendářní výročí včetně přestupného dne', () => {
    expect(addCalendarYears(at(2024, 2, 29), 1)).toBe(at(2025, 2, 28));
    expect(addCalendarYears(at(2024, 2, 29), 4)).toBe(at(2028, 2, 29));
  });

  it('odečte 4 body po 12 měsících, další 4 po 24 a zbytek po 36', () => {
    const start = at(2024, 4, 17);
    const original = { points: 10, lastOffenceAt: start, banUntil: null };
    expect(advanceDriverPoints(original, addCalendarYears(start, 1))).toMatchObject({ state: { points: 6 }, removedPoints: 4, banEnded: false });
    expect(advanceDriverPoints(original, addCalendarYears(start, 2))).toMatchObject({ state: { points: 2 }, removedPoints: 8 });
    expect(advanceDriverPoints(original, addCalendarYears(start, 3))).toMatchObject({ state: emptyDriverPoints(), removedPoints: 10 });
    expect(advanceDriverPoints(original, addCalendarYears(start, 1) - 1).state.points).toBe(10);
  });

  it('nový bodovaný přestupek znovu spustí lhůtu a dosažení 12 zahájí roční zákaz', () => {
    const account = new DriverPointsAccount();
    const start = at(2026, 12, 18);
    account.restore({ points: 8, lastOffenceAt: start - 100, banUntil: null }, start);
    const result = account.record('red', 0, 'residential', 50, start);
    expect(result).toMatchObject({ awarded: 4, reachedLimit: true, state: { points: 0, lastOffenceAt: null, banUntil: at(2027, 12, 18) } });
    expect(account.isBanned(start)).toBe(true);
    expect(account.record('red', 0, 'motorway', 80, start + 1).awarded).toBe(0);
    expect(account.update(at(2027, 12, 18))).toMatchObject({ state: emptyDriverPoints(), banEnded: true });
    expect(account.isBanned(at(2027, 12, 18))).toBe(false);
  });

  it('odpočet začíná až od posledního bodovaného jednání a nepočítá trest jako běžné konto', () => {
    const start = at(2026, 1, 1);
    expect(nextDriverPointDeduction({ points: 2, lastOffenceAt: start, banUntil: null }, start + 86400)).toEqual({ at: addCalendarYears(start, 1), points: 4 });
    expect(nextDriverPointDeduction({ points: 12, lastOffenceAt: start, banUntil: addCalendarYears(start, 1) }, start)).toBeNull();
  });

  it('zahodí neplatná a neúplná data uložená hráčem', () => {
    expect(sanitizeDriverPoints({ points: 999, lastOffenceAt: 12, banUntil: null })).toEqual({ points: 0, lastOffenceAt: null, banUntil: addCalendarYears(12, 1) });
    expect(sanitizeDriverPoints({ points: -4, lastOffenceAt: 12, banUntil: null })).toEqual(emptyDriverPoints());
    expect(sanitizeDriverPoints({ points: 5, lastOffenceAt: NaN, banUntil: null })).toEqual(emptyDriverPoints());
    expect(sanitizeDriverPoints({ points: 4.5, lastOffenceAt: 12, banUntil: null })).toEqual(emptyDriverPoints());
  });

  it('překládá bodová hlášení se správným českým i anglickým plurálem', () => {
    expect(tIn('cs', 'driverPoints.awarded', { count: 2, points: 2, total: 2 })).toBe('Zapsány 2 body; konto 2/12.');
    expect(tIn('en', 'driverPoints.awarded', { count: 1, points: 1, total: 1 })).toBe('Recorded 1 point; account 1/12.');
    expect(tIn('cs', 'driverPoints.deducted', { count: 4, points: 4, total: 0 })).toBe('Odečteny 4 body; konto nyní 0/12.');
  });
});
