import { describe, expect, it } from 'vitest';
import { sunTimes } from '../../src/city/sun';
import {
  chairliftHours, christmasMarketHours, christmasMarketSoon, petrinTowerHours, VENUES, zooHours, type Day,
} from '../../src/attractions/calendar';
import { casematesHours, casematesTour } from '../../src/attractions/casematesSchedule';
import { cathedralHours, southTowerHours } from '../../src/attractions/catalogVisitHours';
import { klementinumTourHours } from '../../src/interiors/klementinumPlan';
import { rinkSessions } from '../../src/attractions/rinkSchedule';
import { museumHours } from '../../src/activities/purchaseLogic';
import { queueSize } from '../../src/city/queues';

const days: Array<[string, Day]> = [
  ['24. 12. 2026', { y: 2026, m: 12, d: 24 }],
  ['25. 12. 2026', { y: 2026, m: 12, d: 25 }],
  ['26. 12. 2026', { y: 2026, m: 12, d: 26 }],
  ['28. 12. 2026', { y: 2026, m: 12, d: 28 }],
  ['31. 12. 2026', { y: 2026, m: 12, d: 31 }],
  ['1. 1. 2027', { y: 2027, m: 1, d: 1 }],
];
const expectDays = (name: string, fn: (day: Day) => unknown, expected: Record<string, unknown>) => {
  it(name, () => {
    for (const [label, day] of days) expect(fn(day), label).toEqual(expected[label]);
  });
};

describe('vánoční a novoroční provoz 2026/27', () => {
  expectDays('Zoo Praha', zooHours, {
    '24. 12. 2026': { open: 9, close: 16, lastEntry: 14 },
    '25. 12. 2026': { open: 9, close: 16, lastEntry: 15.5 },
    '26. 12. 2026': { open: 9, close: 16, lastEntry: 15.5 },
    '28. 12. 2026': { open: 9, close: 16, lastEntry: 15.5 },
    '31. 12. 2026': { open: 9, close: 16, lastEntry: 15.5 },
    '1. 1. 2027': { open: 9, close: 16, lastEntry: 15.5 },
  });
  expectDays('sedačková lanovka v Zoo (DPP)', chairliftHours, {
    '24. 12. 2026': { open: 9.5, close: 14 },
    '25. 12. 2026': { open: 9.5, close: 16 },
    '26. 12. 2026': { open: 9.5, close: 16 },
    '28. 12. 2026': null,
    '31. 12. 2026': { open: 9.5, close: 14 },
    '1. 1. 2027': { open: 9.5, close: 16 },
  });
  expectDays('botanická zahrada – venkovní expozice', (d) => VENUES.botanic.hours(d), {
    '24. 12. 2026': { open: 9, close: 14 },
    '25. 12. 2026': { open: 9, close: 16 },
    '26. 12. 2026': { open: 9, close: 21 },
    '28. 12. 2026': { open: 9, close: 16 },
    '31. 12. 2026': { open: 9, close: 14 },
    '1. 1. 2027': { open: 9, close: 21 },
  });
  expectDays('Trojský zámek mimo sezónu', (d) => VENUES.troja.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null, '26. 12. 2026': null,
    '28. 12. 2026': null, '31. 12. 2026': null, '1. 1. 2027': null,
  });
  expectDays('Národní muzeum', (d) => museumHours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 10, close: 18 },
    '26. 12. 2026': { open: 10, close: 18 },
    '28. 12. 2026': { open: 10, close: 18 },
    '31. 12. 2026': { open: 10, close: 18 },
    '1. 1. 2027': null,
  });
  expectDays('Národní technické muzeum', (d) => VENUES.ntm.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 11, close: 18 },
    '26. 12. 2026': { open: 9, close: 18 },
    '28. 12. 2026': { open: 9, close: 18 },
    '31. 12. 2026': { open: 9, close: 16 },
    '1. 1. 2027': { open: 11, close: 18 },
  });
  expectDays('Muzeum Prahy – hlavní budova (Florenc)', (d) => VENUES.florenc.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null, '26. 12. 2026': null,
    '28. 12. 2026': null,
    '31. 12. 2026': { open: 10, close: 14 },
    '1. 1. 2027': { open: 10, close: 18 },
  });
  expectDays('NGP – Veletržní palác', (d) => VENUES.veletrzni.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null,
    '26. 12. 2026': { open: 10, close: 18 },
    '28. 12. 2026': null,
    '31. 12. 2026': { open: 10, close: 16 },
    '1. 1. 2027': null,
  });
  expectDays('Klášter sv. Anežky České', (d) => VENUES.anezsky.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null,
    '26. 12. 2026': { open: 10, close: 18 },
    '28. 12. 2026': null,
    '31. 12. 2026': { open: 10, close: 16 },
    '1. 1. 2027': null,
  });
  expectDays('Židovské muzeum – objekty ŽMP (synagogy a hřbitov)', (d) => VENUES.jewishMuseum.hours(d), {
    '24. 12. 2026': { open: 9, close: 14 },
    '25. 12. 2026': { open: 9, close: 16.5 },
    '26. 12. 2026': null,
    '28. 12. 2026': { open: 9, close: 16.5 },
    '31. 12. 2026': { open: 9, close: 16.5 },
    '1. 1. 2027': { open: 11, close: 16.5 },
  });
  expectDays('Staronová synagoga', (d) => VENUES.oldNew.hours(d), {
    '24. 12. 2026': { open: 9, close: 14 },
    '25. 12. 2026': { open: 9, close: Math.round(sunTimes(2026, 12, 25).set * 60 - 60) / 60 },
    '26. 12. 2026': null,
    '28. 12. 2026': { open: 9, close: 17 },
    '31. 12. 2026': { open: 9, close: 17 },
    '1. 1. 2027': { open: 11, close: Math.min(16.5, Math.round(sunTimes(2027, 1, 1).set * 60 - 60) / 60) },
  });
  expectDays('Palác Savarin – Muchovo muzeum', (d) => VENUES.savarin.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 10, close: 16 },
    '26. 12. 2026': { open: 10, close: 16 },
    '28. 12. 2026': { open: 10, close: 18 },
    '31. 12. 2026': { open: 10, close: 16 },
    '1. 1. 2027': { open: 10, close: 18 },
  });
  expectDays('Stará celnice – Muzeum komunismu', (d) => VENUES.celnice.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 9, close: 20, lastEntry: 19.5 },
    '26. 12. 2026': { open: 9, close: 20, lastEntry: 19.5 },
    '28. 12. 2026': { open: 9, close: 20, lastEntry: 19.5 },
    '31. 12. 2026': { open: 9, close: 20, lastEntry: 19.5 },
    '1. 1. 2027': { open: 9, close: 20, lastEntry: 19.5 },
  });
  expectDays('Muzeum MHD Střešovice', (d) => VENUES.transportMuseum.hours(d), {
    '24. 12. 2026': { open: 9, close: 14 },
    '25. 12. 2026': null,
    '26. 12. 2026': { open: 9, close: 17 },
    '28. 12. 2026': null,
    '31. 12. 2026': { open: 9, close: 17 },
    '1. 1. 2027': { open: 11, close: 17 },
  });
  expectDays('Lapidárium Národního muzea', (d) => VENUES.lapidarium.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null, '26. 12. 2026': null,
    '28. 12. 2026': null, '31. 12. 2026': null, '1. 1. 2027': null,
  });
  expectDays('Národní památník na Vítkově', (d) => VENUES.vitkov.hours(d), {
    '24. 12. 2026': null, '25. 12. 2026': null, '26. 12. 2026': null,
    '28. 12. 2026': null, '31. 12. 2026': null, '1. 1. 2027': null,
  });
  expectDays('Klementinum – barokní knihovna', klementinumTourHours, {
    '24. 12. 2026': { open: 8, close: 15 },
    '25. 12. 2026': { open: 11, close: 21 },
    '26. 12. 2026': { open: 8, close: 21 },
    '28. 12. 2026': { open: 8, close: 21 },
    '31. 12. 2026': { open: 8, close: 16 },
    '1. 1. 2027': { open: 11, close: 21 },
  });
  expectDays('Strahovská knihovna', (d) => VENUES.strahov.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': null,
    '26. 12. 2026': { open: 9, close: 17, lastEntry: 16.5 },
    '28. 12. 2026': { open: 9, close: 17, lastEntry: 16.5 },
    '31. 12. 2026': { open: 9, close: 12 },
    '1. 1. 2027': { open: 12, close: 17, lastEntry: 16.5 },
  });
  expectDays('Štefánikova hvězdárna', (d) => VENUES.observatory.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 14, close: 20 },
    '26. 12. 2026': { open: 10, close: 20 },
    '28. 12. 2026': { open: 14, close: 20 },
    '31. 12. 2026': null,
    '1. 1. 2027': { open: 14, close: 20 },
  });
  expectDays('Planetárium Praha', (d) => VENUES.planetarium.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 13, close: 20.5 },
    '26. 12. 2026': { open: 10.5, close: 20.5 },
    '28. 12. 2026': { open: 10.5, close: 20.5 },
    '31. 12. 2026': null,
    '1. 1. 2027': { open: 13, close: 20.5 },
  });
  expectDays('Zrcadlové bludiště na Petříně', (d) => VENUES.maze.hours(d), {
    '24. 12. 2026': { open: 10, close: 15 },
    '25. 12. 2026': { open: 11, close: 18 },
    '26. 12. 2026': { open: 10, close: 19 },
    '28. 12. 2026': { open: 10, close: 18 },
    '31. 12. 2026': { open: 10, close: 16 },
    '1. 1. 2027': { open: 11, close: 19 },
  });
  expectDays('Petřínská rozhledna', petrinTowerHours, {
    '24. 12. 2026': { open: 10, close: 15 },
    '25. 12. 2026': { open: 11, close: 18 },
    '26. 12. 2026': { open: 10, close: 19 },
    '28. 12. 2026': { open: 10, close: 18 },
    '31. 12. 2026': { open: 10, close: 16 },
    '1. 1. 2027': { open: 11, close: 19 },
  });
  expectDays('Zlatá ulička', (d) => VENUES.zlata.hours(d), {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 9, close: 17 },
    '26. 12. 2026': { open: 9, close: 17 },
    '28. 12. 2026': { open: 9, close: 17 },
    '31. 12. 2026': { open: 9, close: 17 },
    '1. 1. 2027': { open: 9, close: 17 },
  });
  expectDays('Katedrála sv. Víta', cathedralHours, {
    '24. 12. 2026': { open: 9, close: 12, lastEntry: 12 - 20 / 60 },
    '25. 12. 2026': { open: 13, close: 15.5, lastEntry: 15.5 - 20 / 60 },
    '26. 12. 2026': { open: 12.5, close: 17, lastEntry: 17 - 20 / 60 },
    '28. 12. 2026': { open: 9, close: 17, lastEntry: 17 - 20 / 60 },
    '31. 12. 2026': { open: 9, close: 15, lastEntry: 15 - 20 / 60 },
    '1. 1. 2027': { open: 12.5, close: 17, lastEntry: 17 - 20 / 60 },
  });
  expectDays('Velká jižní věž katedrály', southTowerHours, {
    '24. 12. 2026': null,
    '25. 12. 2026': { open: 10, close: 17, lastEntry: 16.5 },
    '26. 12. 2026': { open: 10, close: 17, lastEntry: 16.5 },
    '28. 12. 2026': { open: 10, close: 17, lastEntry: 16.5 },
    '31. 12. 2026': { open: 10, close: 17, lastEntry: 16.5 },
    '1. 1. 2027': { open: 10, close: 17, lastEntry: 16.5 },
  });
  expectDays('Vánoční trhy Staroměstské náměstí', christmasMarketHours, {
    '24. 12. 2026': { open: 10, close: 14 },
    '25. 12. 2026': { open: 12, close: 22 },
    '26. 12. 2026': { open: 12, close: 22 },
    '28. 12. 2026': { open: 10, close: 22 },
    '31. 12. 2026': { open: 10, close: 22 },
    '1. 1. 2027': { open: 10, close: 22 },
  });
  expectDays('Vyšehradské kasematy ke Gorlici', casematesHours, {
    '24. 12. 2026': { open: 9.5, close: 17 },
    '25. 12. 2026': { open: 9.5, close: 17 },
    '26. 12. 2026': { open: 9.5, close: 17 },
    '28. 12. 2026': { open: 9.5, close: 17 },
    '31. 12. 2026': { open: 9.5, close: 17 },
    '1. 1. 2027': { open: 10, close: 18 },
  });
  expectDays('Kluziště Václavské náměstí', (d) => rinkSessions('wenceslas', d), {
    '24. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 22 }],
    '25. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 22 }],
    '26. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 22 }],
    '28. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 22 }],
    '31. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }],
    '1. 1. 2027': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 22 }],
  });
  expectDays('Kluziště Letná', (d) => rinkSessions('letna', d), {
    '24. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 16 }],
    '25. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 21 }],
    '26. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 21 }],
    '28. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 21 }],
    '31. 12. 2026': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 20 }],
    '1. 1. 2027': [{ open: 9, close: 12 }, { open: 12.5, close: 15 }, { open: 15.75, close: 18 }, { open: 18.5, close: 21 }],
  });
});

describe('doplňkové kontroly svátečních pravidel', () => {
  it('fronta na trh se řídí svátečními hodinami; mimo sezónu je zavřená', () => {
    for (const [, day] of days) {
      const h = christmasMarketHours(day)!;
      expect(queueSize('market', h.open * 3600, true, false, h), `${day.d}. ${day.m}.`).toBeGreaterThan(0);
      expect(queueSize('market', h.close * 3600, true, false, h), `${day.d}. ${day.m}.`).toBe(0);
    }
    expect(christmasMarketHours({ y: 2026, m: 11, d: 27 })).toBeNull();
    expect(christmasMarketHours({ y: 2027, m: 1, d: 7 })).toBeNull();
    expect(queueSize('market', 11 * 3600, true, false, christmasMarketHours({ y: 2026, m: 12, d: 25 }))).toBe(0);
    expect(queueSize('market', 12 * 3600, true, false, christmasMarketHours({ y: 2026, m: 12, d: 25 }))).toBeGreaterThan(0);
  });
  it('trh se chystá jen poslední týden před otevřením 28. 11.', () => {
    const soon = [[11, 20], [11, 21], [11, 27], [11, 28], [12, 24], [1, 6], [6, 25]].map(([m, d]) => christmasMarketSoon({ y: 2026, m, d }));
    expect(soon).toEqual([false, true, true, false, false, false, false]);
  });
  it('kasematy na Nový rok nabídnou i poslední prohlídku v 17 h', () => {
    const nyd = { y: 2027, m: 1, d: 1 };
    expect(casematesTour(nyd, 17)).toEqual({ boarding: true, start: 17 });
    expect(casematesTour(nyd, 18)).toEqual({ boarding: false, start: null });
    expect(casematesTour({ y: 2026, m: 12, d: 24 }, 17)).toEqual({ boarding: false, start: null });
  });
  it('Staronová synagoga zavírá v pátek před šabatem', () => {
    const h = VENUES.oldNew.hours({ y: 2026, m: 12, d: 25 })!;
    expect(h.open).toBe(9);
    expect(h.close).toBeCloseTo(Math.round(sunTimes(2026, 12, 25).set * 60 - 60) / 60, 6);
    expect(h.close).toBeLessThan(16.5);
  });
});
