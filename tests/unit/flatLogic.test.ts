import { describe, expect, it } from 'vitest';
import { AREA, FLATS, nextAnniversary, PURCHASE, type FlatSave } from '../../src/activities/flatLogic';

const rent = (month: number, day: number): FlatSave => ({ id: 'vinohrady', tenure: 'rent', month, day, inside: false });
// Index měsíce ve smyslu FlatSave: rok * 12 + (měsíc - 1).
const idx = (y: number, m: number) => y * 12 + m - 1;

describe('flatLogic nextAnniversary', () => {
  it('další výročí je stejný den následujícího měsíce', () => {
    expect(nextAnniversary(rent(idx(2026, 6), 15))).toBe(Date.UTC(2026, 6, 15));
    expect(nextAnniversary(rent(idx(2026, 1), 1))).toBe(Date.UTC(2026, 1, 1));
  });

  it('přes prosinec přejde do ledna následujícího roku', () => {
    expect(nextAnniversary(rent(idx(2026, 12), 20))).toBe(Date.UTC(2027, 0, 20));
    expect(nextAnniversary(rent(idx(2026, 12), 31))).toBe(Date.UTC(2027, 0, 31));
  });

  it('smlouva z 31. se v únoru uskromní na jeho poslední den', () => {
    expect(nextAnniversary(rent(idx(2027, 1), 31))).toBe(Date.UTC(2027, 1, 28));
    expect(nextAnniversary(rent(idx(2027, 3), 31))).toBe(Date.UTC(2027, 3, 30));
  });

  it('po únoru se výročí smlouvy z 31. vrátí na 31., protože uložený den zůstává 31', () => {
    expect(nextAnniversary(rent(idx(2027, 2), 31))).toBe(Date.UTC(2027, 2, 31));
    expect(nextAnniversary(rent(idx(2027, 4), 31))).toBe(Date.UTC(2027, 4, 31));
  });

  it('v přestupném roce připadne únorové výročí na 29.', () => {
    expect(nextAnniversary(rent(idx(2028, 1), 31))).toBe(Date.UTC(2028, 1, 29));
    expect(nextAnniversary(rent(idx(2028, 1), 30))).toBe(Date.UTC(2028, 1, 29));
  });

  it('vrací půlnoc UTC přesně na vypočtené datum', () => {
    const result = new Date(nextAnniversary(rent(idx(2026, 9), 7)));
    expect(result.toISOString()).toBe('2026-10-07T00:00:00.000Z');
  });

  it('kupní cena je plocha krát sazba za metr a byty mají různá stání i dveře', () => {
    expect(AREA).toBe(30);
    expect(PURCHASE).toBe(AREA * 186408);
    expect(FLATS.map(f => f.id)).toEqual(['vinohrady', 'zizkov']);
    for (const flat of FLATS) {
      expect(Math.hypot(flat.parking.x - flat.x, flat.parking.z - flat.z)).toBeGreaterThan(1);
      expect(flat.rate).toBeGreaterThan(0);
    }
  });
});
