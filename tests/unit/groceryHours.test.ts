import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { groceryStatus, parseHours, weekStatus } from '../../src/activities/groceryHours';
import { openingText } from '../../src/activities/openingText';

const stamp = (y: number, m: number, d: number, h: number) => Date.UTC(y, m - 1, d) / 1000 + h * 3600;
const at = (hours: string | null, holidayBan: boolean, y: number, m: number, d: number, h: number) =>
  groceryStatus({ hours, holidayBan }, { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() }, h * 3600);
const text = (hours: string | null, ban: boolean, y: number, m: number, d: number, h: number) => openingText(at(hours, ban, y, m, d, h), stamp(y, m, d, h));
const WEEK = 'Mo-Fr 07:00-21:00; Sa 08:00-20:00; Su 09:00-19:00';

it('řídí se dnem v týdnu', () => {
  expect(at(WEEK, true, 2026, 6, 15, 20.5)).toEqual({ status: { open: true, closesAt: stamp(2026, 6, 15, 21) }, estimated: false });
  expect(text(WEEK, true, 2026, 6, 15, 20.5)).toBe('otevřeno do 21:00');
  expect(text(WEEK, true, 2026, 6, 20, 7.5)).toBe('zavřeno, otevírá v 8:00');
  expect(text(WEEK, true, 2026, 6, 20, 20)).toBe('zavřeno, otevírá zítra v 9:00');
});

it('velká prodejna má 24. 12. do poledne, 25. a 26. 12., 1. 1. a na Velikonoční pondělí zavřeno', () => {
  expect(text(WEEK, true, 2026, 12, 24, 11)).toBe('otevřeno do 12:00');
  expect(at(WEEK, true, 2026, 12, 24, 12).status).toEqual({ open: false, reason: 'retailHoliday', nextOpen: stamp(2026, 12, 27, 9) });
  for (const [y, m, d] of [[2026, 12, 25], [2026, 12, 26], [2027, 1, 1], [2027, 3, 29], [2026, 5, 8], [2026, 9, 28], [2026, 10, 28]]) {
    expect(at(WEEK, true, y, m, d, 12).status).toMatchObject({ open: false, reason: 'retailHoliday' });
  }
  // na Velký pátek, 1. 5., 5. a 6. 7. a 17. 11. zákaz neplatí
  for (const [y, m, d] of [[2027, 3, 26], [2026, 5, 1], [2026, 7, 6], [2026, 11, 17]]) expect(at(WEEK, true, y, m, d, 12).status.open).toBe(true);
});

it('večerka a supermarket s výjimkou o svátcích prodávají', () => {
  for (const [y, m, d] of [[2026, 12, 24], [2026, 12, 25], [2027, 1, 1]]) expect(at(WEEK, false, y, m, d, 13).status.open).toBe(true);
});

it('údaj PH zavře i večerku, zákaz ale neruší', () => {
  expect(at('Mo-Su 06:00-23:00; PH off', false, 2026, 11, 17, 12).status.open).toBe(false);
  expect(at('Mo-Su 06:00-23:00; PH off', false, 2026, 11, 18, 12).status.open).toBe(true);
  expect(text('Mo-Fr 08:00-21:30; PH 10:00-19:00', false, 2026, 11, 17, 12)).toBe('otevřeno do 19:00');
  expect(at('Mo-Su,PH 07:00-23:00', true, 2026, 12, 25, 12).status.open).toBe(false);
});

it('přes půlnoc patří konec dalšímu dni a zákaz ho utne', () => {
  expect(text('Mo-Su 08:00-02:00', false, 2026, 6, 16, 1)).toBe('otevřeno do 2:00');
  expect(text('Mo-Su 08:00-02:00', false, 2026, 6, 16, 2)).toBe('zavřeno, otevírá v 8:00');
  expect(text('Mo-Su 08:00-02:00', true, 2026, 9, 27, 23)).toBe('otevřeno do 24:00');
  expect(at('Mo-Su 08:00-02:00', true, 2026, 9, 28, 1).status.open).toBe(false);
  expect(text('Mo-Fr 07:00-24:00', false, 2026, 6, 15, 12)).toBe('otevřeno do 24:00');
});

it('nonstop se zavře jen kvůli zákazu', () => {
  expect(at('24/7', false, 2026, 12, 25, 3)).toEqual({ status: { open: true, closesAt: null }, estimated: false });
  expect(text('24/7', true, 2026, 12, 20, 12)).toBe('otevřeno nonstop');
  expect(text('24/7', true, 2026, 12, 24, 10)).toBe('otevřeno do 12:00');
  expect(text('24/7', true, 2026, 12, 26, 10)).toBe('zavřeno, otevírá zítra v 0:00');
  expect(text('Mo-Su 07:00-18:30,19:00-06:30', false, 2026, 6, 15, 18.75)).toBe('zavřeno, otevírá v 19:00');
  expect(text('off', false, 2026, 6, 15, 12)).toBe('zavřeno');
});

it('nečitelný nebo chybějící údaj nechá odhad, supermarketu i se zákazem', () => {
  for (const bad of ['Mo-Fr 14:00+', 'Mo-Fr', 'sunrise-sunset', 'Mo-Fr 25:00-26:00', 'week 1-10 Mo 08:00-10:00']) expect(parseHours(bad)).toBeNull();
  expect(at('Mo-Fr 14:00+; Sa,Su 12:00+', false, 2026, 6, 15, 8)).toEqual(at(null, false, 2026, 6, 15, 8));
  expect(text(null, false, 2026, 6, 15, 12)).toBe('obvykle otevřeno do 22:00');
  expect(text(null, false, 2026, 6, 15, 23)).toBe('zavřeno, obvykle otevírá zítra v 7:00');
  expect(at(null, true, 2026, 12, 25, 12).status.open).toBe(false);
  expect(at(null, false, 2026, 12, 25, 12).status.open).toBe(true);
});

it('středník pravidlo nahradí, čárka doplní, pořadí dní může jít přes neděli', () => {
  const hour = (s: string, d: number, h: number) => weekStatus(parseHours(s)!, false, { y: 2026, m: 6, d, wd: 0 }, h * 3600).open;
  expect(hour('Mo-Su 08:00-22:00; Sa 10:00-12:00', 20, 9)).toBe(false);
  expect(hour('Mo-Sa 07:30-23:00, Sa 09:00-21:00', 20, 22)).toBe(true);
  expect(hour('Mo-Fr 10:00-13:30, 14:00-18:30', 15, 13.75)).toBe(false);
  expect(hour('Mo-Fr 10:00-13:30, 14:00-18:30', 15, 18)).toBe(true);
  expect(hour('Su-Th 10:00-24:00, Fr,Sa 10:00-02:00', 21, 1)).toBe(true);
  expect(hour('Su-Th 10:00-24:00, Fr,Sa 10:00-02:00', 22, 1)).toBe(false);
});

it('ve vydaných datech se nepřečtou jen otevřené konce', () => {
  const { hours } = JSON.parse(readFileSync('public/data/groceries.json', 'utf8')) as { hours: string[] };
  expect(hours.filter(h => !parseHours(h))).toEqual(['Mo-Fr 08:00-18:00+; Sa,Su 09:00-18:00+', 'Mo-Fr 14:00+; Sa,Su 12:00+']);
});
