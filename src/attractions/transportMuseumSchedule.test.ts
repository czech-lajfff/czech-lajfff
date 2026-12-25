import { describe, expect, it } from 'vitest';
import { isOpenAt } from './calendar';
import { line41Day, line41Departures, nextLine41Departure, transportMuseumHours } from './transportMuseumSchedule';
import { line41DeparturePrecision } from '../transit/historicTramSchedule';

const day = (m: number, d: number, y = 2026) => ({ y, m, d });

describe('Muzeum MHD a linka 41', () => {
  it('muzeum otevírá o víkendech a svátcích i v zimě', () => {
    expect(transportMuseumHours(day(12, 12))).toEqual({ open: 9, close: 17 });
    expect(transportMuseumHours(day(12, 13))).toEqual({ open: 9, close: 17 });
    expect(transportMuseumHours(day(12, 11))).toBeNull();
    expect(transportMuseumHours(day(6, 15))).toBeNull();
    expect(isOpenAt(transportMuseumHours(day(4, 3)), 8.999)).toBe(false); // Velký pátek
    expect(isOpenAt(transportMuseumHours(day(4, 3)), 9)).toBe(true);
    expect(isOpenAt(transportMuseumHours(day(4, 6)), 17)).toBe(false); // Velikonoční pondělí
  });

  it('respektuje doložené výjimky na přelomu let 2025/2026 a 2026/2027', () => {
    expect(transportMuseumHours(day(12, 24, 2025))).toEqual({ open: 9, close: 14 });
    expect(transportMuseumHours(day(12, 25, 2025))).toBeNull();
    expect(transportMuseumHours(day(12, 31, 2025))).toEqual({ open: 9, close: 17 });
    expect(isOpenAt(transportMuseumHours(day(1, 1)), 10)).toBe(false);
    expect(isOpenAt(transportMuseumHours(day(1, 1)), 11)).toBe(true);
    expect(transportMuseumHours(day(12, 24))).toEqual({ open: 9, close: 14 });
    expect(transportMuseumHours(day(12, 25))).toBeNull();
    expect(transportMuseumHours(day(12, 31))).toEqual({ open: 9, close: 17 });
    expect(transportMuseumHours(day(1, 1, 2027))).toEqual({ open: 11, close: 17 });
  });

  it('dodržuje doloženou sezónu 2026 a pro další roky používá výslovně modelový rozpis', () => {
    expect(line41Day(day(3, 22))).toBe('offSeason');
    expect(line41Day(day(3, 28))).toBe('service');
    expect(line41Day(day(6, 15))).toBe('noService');
    expect(line41Day(day(7, 6))).toBe('service');
    expect(line41Day(day(11, 17))).toBe('service');
    expect(line41Day(day(11, 18))).toBe('offSeason');
    expect(line41Day(day(12, 19))).toBe('offSeason');
    expect(line41Day(day(1, 2, 2027))).toBe('offSeason');
    expect(line41Day(day(4, 4, 2027))).toBe('modelSchedule');
  });

  it('před zveřejněním podzimních minut ukazuje interval, přesný rozpis pak jen ve správných dnech', () => {
    const autumn = day(9, 5);
    expect(line41Departures(autumn)).toEqual([630, 720, 810, 900, 990]);
    expect(line41DeparturePrecision(autumn)).toBe('published');
    expect(nextLine41Departure(autumn, 10.5)).toBe(630);
    expect(nextLine41Departure(autumn, 10.501)).toBe(720);
    expect(nextLine41Departure(autumn, 16.501)).toBeUndefined();
    expect(line41Departures(day(8, 30))).toEqual([600, 690, 780, 870, 960]);
    expect(line41DeparturePrecision(day(8, 30))).toBe('approximate');
    expect(line41Departures(day(9, 7))).toEqual([]);
    expect(nextLine41Departure(day(12, 19), 10)).toBeUndefined();
  });
});
