import { describe, expect, it } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import { isCzechHoliday, openingStatus, type OpeningCategory } from '../../src/activities/openingHours';

const stamp = (y: number, m: number, d: number, h: number) => Date.UTC(y, m - 1, d, h) / 1000;
const day = (y: number, m: number, d: number) => ({ y, m, d, wd: new Date(stamp(y, m, d, 0) * 1000).getUTCDay() });
const at = (type: OpeningCategory, y: number, m: number, d: number, h: number, area?: number) =>
  openingStatus(type, day(y, m, d), h * 3600, area);

describe('Otevírací hodiny podle pražského kalendáře', () => {
  it('použije pražský den a čas i kolem půlnoci a v testu po setDate', () => {
    // V UTC ještě neděle; v Praze je letní pondělí 00:30.
    const time = new GameTime(undefined, () => Date.UTC(2026, 5, 14, 22, 30));
    expect(openingStatus('shop', time.today, time.seconds)).toEqual({
      open: false, reason: 'outsideHours', nextOpen: stamp(2026, 6, 15, 7),
    });
    time.setDate(2026, 6, 20); time.seconds = 7 * 3600;
    expect(openingStatus('shop', time.today, time.seconds)).toMatchObject({ open: false, nextOpen: stamp(2026, 6, 20, 8) });
  });

  it('otevírá včetně počátečního času a zavírá přesně na konci směny', () => {
    expect(at('shop', 2026, 6, 15, 7)).toEqual({ open: true, closesAt: stamp(2026, 6, 15, 22) });
    expect(at('shop', 2026, 6, 15, 22 - 1 / 3600).open).toBe(true);
    expect(at('shop', 2026, 6, 15, 22)).toEqual({ open: false, reason: 'outsideHours', nextOpen: stamp(2026, 6, 16, 7) });
  });

  it('noční směna pokračuje z pátku do soboty a její konec patří až sobotě', () => {
    expect(at('pub', 2026, 6, 19, 23)).toEqual({ open: true, closesAt: stamp(2026, 6, 20, 3) });
    expect(at('pub', 2026, 6, 20, 2.5)).toEqual({ open: true, closesAt: stamp(2026, 6, 20, 3) });
    expect(at('pub', 2026, 6, 20, 3)).toEqual({ open: false, reason: 'outsideHours', nextOpen: stamp(2026, 6, 20, 11) });
    expect(at('pub', 2026, 6, 22, 2)).toMatchObject({ open: false });
  });

  it('bez obecného rozpisu nezavírá jiné druhy interiérů', () => {
    expect(openingStatus('municipal-visit', day(2026, 12, 25), 3 * 3600)).toEqual({ open: true, closesAt: null });
    expect(openingStatus('constructor', day(2026, 12, 25), 3 * 3600)).toEqual({ open: true, closesAt: null });
  });

  it('kancelář přeskočí víkend i dva následující svátky', () => {
    expect(at('office', 2027, 7, 3, 10)).toEqual({ open: false, reason: 'dayOff', nextOpen: stamp(2027, 7, 7, 8) });
    expect(at('bank', 2027, 7, 5, 10)).toEqual({ open: false, reason: 'publicHoliday', nextOpen: stamp(2027, 7, 7, 8) });
    expect(at('hotel', 2026, 12, 25, 3)).toEqual({ open: true, closesAt: null });
    expect(at('church', 2026, 12, 25, 12).open).toBe(true);
  });

  it.each([[2024, 3, 29, 4, 1], [2026, 4, 3, 4, 6], [2027, 3, 26, 3, 29], [2038, 4, 23, 4, 26]])(
    'počítá pohyblivé svátky v roce %i, ale prodej omezuje jen o Velikonočním pondělí',
    (y, fm, fd, mm, md) => {
      expect(isCzechHoliday(day(y, fm, fd))).toBe(true);
      expect(isCzechHoliday(day(y, mm, md))).toBe(true);
      expect(isCzechHoliday(day(y, mm, md + 1))).toBe(false);
      expect(at('shop', y, fm, fd, 12, 500).open).toBe(true);
      expect(at('shop', y, mm, md, 12, 500)).toMatchObject({ open: false, reason: 'retailHoliday' });
    },
  );

  it.each([[1, 1], [5, 8], [9, 28], [10, 28], [12, 25], [12, 26]])(
    'prodejna nad 200 m² má %i/%i zavřeno, právě 200 m² a lékárna mají výjimku',
    (m, d) => {
      expect(isCzechHoliday(day(2026, m, d))).toBe(true);
      expect(at('shop', 2026, m, d, 11, 200.01)).toMatchObject({ open: false, reason: 'retailHoliday' });
      expect(at('shop', 2026, m, d, 11, 200).open).toBe(true);
      expect(at('pharmacy', 2026, m, d, 11, 500).open).toBe(true);
    },
  );

  it('o jiných pevných svátcích zákon velkou prodejnu nezavírá', () => {
    for (const [m, d] of [[5, 1], [7, 5], [7, 6], [11, 17]]) {
      expect(isCzechHoliday(day(2026, m, d))).toBe(true);
      expect(at('mall', 2026, m, d, 12, 500).open).toBe(true);
    }
  });

  it('bez výměry rozliší malou večerku a modelovou velkoprodejnu', () => {
    expect(at('shop', 2026, 12, 25, 21).open).toBe(true);
    expect(at('mall', 2026, 12, 25, 12)).toMatchObject({ open: false, reason: 'retailHoliday' });
    expect(at('mall', 2026, 12, 25, 12, 200).open).toBe(true);
  });

  it('24. 12. až od 12:00, příští otevření přes oba vánoční svátky', () => {
    expect(at('mall', 2026, 12, 24, 12 - 1 / 3600, 500)).toEqual({ open: true, closesAt: stamp(2026, 12, 24, 12) });
    expect(at('mall', 2026, 12, 24, 12, 500)).toEqual({ open: false, reason: 'retailHoliday', nextOpen: stamp(2026, 12, 27, 9) });
    expect(at('shop', 2026, 12, 24, 13, 200).open).toBe(true);
    expect(at('mall', 2026, 12, 31, 22, 500)).toMatchObject({ nextOpen: stamp(2027, 1, 2, 9) });
  });
});
