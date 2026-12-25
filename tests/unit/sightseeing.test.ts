import { describe, expect, it } from 'vitest';
import { advanceVoyage, boardingOpen, nextSailing, type Voyage } from '../../src/transit/sightseeingSchedule';

const hm = (hour: number, minute = 0) => (hour * 60 + minute) * 60;
const friday = { y: 2026, m: 12, d: 11 };
const saturday = { ...friday, d: 12 };

describe('plavební řád', () => {
  it('nabízí celoroční okruhy 11–19 h a ukončí nástup přesně při odjezdu', () => {
    const summer = { y: 2027, m: 6, d: 13 };
    const first = nextSailing(summer, hm(9))!;
    expect(first).toMatchObject({ kind: 'regular', price: 450, departure: hm(11), duration: 3000 });
    expect(boardingOpen(first, hm(10, 55) - 0.001)).toBe(false);
    expect(boardingOpen(first, hm(10, 55))).toBe(true);
    expect(boardingOpen(first, hm(11))).toBe(false);
    expect(nextSailing(summer, hm(11))?.departure).toBe(hm(12));
    expect(nextSailing(summer, hm(19) - 1)?.departure).toBe(hm(19));
    expect(nextSailing(summer, hm(19))).toBeUndefined();
  });

  it('vkládá adventní termín jen ve vypsaných dnech roku 2026', () => {
    expect(nextSailing(saturday, hm(15))).toEqual({ kind: 'advent', price: 650, departure: hm(15, 30), duration: 3600 });
    expect(nextSailing(saturday, hm(15, 30))?.departure).toBe(hm(16));
    for (const date of [friday, { ...saturday, y: 2027 }, { ...saturday, d: 26 }])
      expect(nextSailing(date, hm(15))?.kind).toBe('regular');
    expect(nextSailing({ y: 2026, m: 11, d: 28 }, hm(15))?.kind).toBe('advent');
  });
});

describe('stav plavby', () => {
  it('čeká na pražský odjezd a vrátí se za 50 nebo 60 minut podle hodin, ne podle snímků', () => {
    const departureAt = 123000;
    for (const duration of [3000, 3600]) {
      const v: Voyage = { phase: 'boarding', departureAt, duration };
      expect(advanceVoyage(v, departureAt - .001)).toBe(v);
      expect(advanceVoyage(v, departureAt)).toMatchObject({ phase: 'sailing', elapsed: 0 });
      const almost = advanceVoyage(v, departureAt + duration - .25);
      expect(almost).toMatchObject({ phase: 'sailing', elapsed: duration - .25 });
      expect(advanceVoyage(almost, departureAt + 1)).toEqual(almost);
      const arrived = advanceVoyage(almost, departureAt + duration);
      expect(arrived).toEqual({ phase: 'arrived' });
      expect(advanceVoyage(v, departureAt + duration + 1)).toEqual(arrived);
      expect(advanceVoyage(arrived, departureAt + duration + 1)).toBe(arrived);
    }
  });
});
