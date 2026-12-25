import { describe, expect, it } from 'vitest';
import { cnbReference, exchangeRates, freeMuseumDays, scheduledShows } from '../../src/activities/purchaseRecords';
import { dateKey } from '../../src/activities/purchaseLogic';

function parseKey(key: number): Date {
  const y = Math.floor(key / 10000), m = Math.floor(key / 100) % 100, d = key % 100;
  return new Date(Date.UTC(y, m - 1, d));
}

describe('purchaseRecords', () => {
  it('dny volného vstupu jsou reálná kalendářní data v rozmezí 2026–2027', () => {
    expect(freeMuseumDays.size).toBe(19);
    for (const key of freeMuseumDays) {
      const date = parseKey(key);
      expect(dateKey({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() })).toBe(key);
      expect(date.getUTCFullYear()).toBeGreaterThanOrEqual(2026);
      expect(date.getUTCFullYear()).toBeLessThanOrEqual(2027);
    }
    const keys = [...freeMuseumDays];
    expect(keys).toEqual([...keys].sort((x, y) => x - y));
    expect(Math.min(...keys)).toBe(20260412);
    expect(Math.max(...keys)).toBe(20271205);
  });

  it('všechny dny volného vstupu připadají na neděli a sousední dny volné nejsou', () => {
    for (const key of freeMuseumDays) expect(parseKey(key).getUTCDay()).toBe(0);
    expect(freeMuseumDays.has(20261206)).toBe(true);
    expect(freeMuseumDays.has(20261207)).toBe(false);
    expect(freeMuseumDays.has(20261205)).toBe(false);
    expect(freeMuseumDays.has(20261224)).toBe(false);
  });

  it('sada volných dnů nemá duplicitu, takže každý den je v seznamu právě jednou', () => {
    expect(new Set([...freeMuseumDays]).size).toBe(freeMuseumDays.size);
  });

  it('referenční kurz ČNB má platné datum a kladnou sazbu v korunách za euro', () => {
    expect(cnbReference.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const parsed = new Date(`${cnbReference.date}T12:00:00Z`);
    expect(Number.isNaN(parsed.getTime())).toBe(false);
    expect(parsed.toISOString().startsWith(cnbReference.date)).toBe(true);
    expect(cnbReference.rate).toBe(24.245);
    expect(cnbReference.rate).toBeGreaterThan(0);
  });

  it('maloobchodní kurzy směnáren doložené nejsou, takže seznam zůstává prázdný', () => {
    expect(exchangeRates).toEqual([]);
    expect(exchangeRates).toHaveLength(0);
  });

  it('naplánované představení má platné datum, čas v rámci dne a kladnou cenu', () => {
    expect(scheduledShows).toHaveLength(1);
    const show = scheduledShows[0];
    expect(show.programme).toBe('theatre');
    const date = parseKey(show.date);
    expect(show.date).toBe(20261220);
    expect(date.getUTCDay()).toBe(0);
    expect(show.start).toBe(19 * 3600);
    expect(show.start).toBeGreaterThanOrEqual(0);
    expect(show.start).toBeLessThan(86400);
    expect(Number.isInteger(show.start)).toBe(true);
    expect(show.price).toBe(250);
    expect(show.price).toBeGreaterThan(0);
  });

  it('každé naplánované představení drží invarianty, na něž spoléhá kalendář', () => {
    for (const show of scheduledShows) {
      expect(['theatre', 'planetarium']).toContain(show.programme);
      const date = parseKey(show.date);
      expect(dateKey({ y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() })).toBe(show.date);
      expect(Number.isInteger(show.start) && show.start >= 0 && show.start < 86400).toBe(true);
      expect(Number.isInteger(show.price) && show.price > 0).toBe(true);
    }
    const dates = scheduledShows.map(s => s.date);
    expect(dates).toEqual([...dates].sort((x, y) => x - y));
  });
});
