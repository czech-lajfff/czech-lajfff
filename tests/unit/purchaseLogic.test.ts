import { describe, expect, it } from 'vitest';
import {
  EXCHANGE_EUR, GALLERY_PRICE, MUSEUM_PRICE, MUSEUM_TICKET_SECONDS,
  museumFreeDay, readEuroCents, readMuseumPass,
} from '../../src/activities/purchaseLogic';

describe('purchaseLogic peněženka a vstupenky', () => {
  it('readEuroCents bere celá nezáporná čísla do milionu eur včetně', () => {
    expect(readEuroCents(0)).toBe(0);
    expect(readEuroCents(1)).toBe(1);
    expect(readEuroCents(250)).toBe(250);
    expect(readEuroCents(100_000_000)).toBe(100_000_000);
  });

  it('readEuroCents neplatný vstup nahradí nulou', () => {
    for (const bad of [-1, 1.5, -0.5, Number.NaN, Number.POSITIVE_INFINITY, 100_000_001, '250', null, undefined, {}, []]) {
      expect(readEuroCents(bad)).toBe(0);
    }
  });

  it('museumFreeDay platí jen v dokumentovaném režimu a jen ve dnech ze seznamu', () => {
    const free = { y: 2026, m: 12, d: 6 };
    const ordinary = { y: 2026, m: 12, d: 7 };
    expect(museumFreeDay('real-life', free)).toBe(true);
    expect(museumFreeDay('real-life', ordinary)).toBe(false);
    expect(museumFreeDay('sports', free)).toBe(false);
    expect(museumFreeDay('real-life', { y: 2027, m: 12, d: 5 })).toBe(true);
  });

  it('readMuseumPass přijme vstupenku platnou přesně 30 dnů od nákupu', () => {
    const from = 1_700_000_000;
    expect(readMuseumPass({ from, until: from + MUSEUM_TICKET_SECONDS })).toEqual({ from, until: from + MUSEUM_TICKET_SECONDS });
    expect(readMuseumPass({ from: 0, until: MUSEUM_TICKET_SECONDS })).toEqual({ from: 0, until: MUSEUM_TICKET_SECONDS });
  });

  it('readMuseumPass odmítne chybějící, záporné a špatně dlouhé vstupenky', () => {
    const from = 1_700_000_000;
    const until = from + MUSEUM_TICKET_SECONDS;
    for (const bad of [
      null, undefined, 'ticket', 42, {}, { from },
      { from, until: until - 1 },
      { from, until: until + 1 },
      { from: -1, until: -1 + MUSEUM_TICKET_SECONDS },
      { from: Number.NaN, until },
      { from, until: Number.POSITIVE_INFINITY },
      { from: String(from), until },
    ]) {
      expect(readMuseumPass(bad)).toBeNull();
    }
  });

  it('ceny a množství směny drží hodnoty, z nichž pokladny počítají', () => {
    expect(MUSEUM_PRICE).toBe(360);
    expect(GALLERY_PRICE).toBe(250);
    expect(EXCHANGE_EUR).toBe(10);
    expect(MUSEUM_TICKET_SECONDS).toBe(30 * 86400);
  });
});
