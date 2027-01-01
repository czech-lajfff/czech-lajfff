// Odjezdy na označníku (nález Nezávislé zkoušky): u Staroměstského náměstí na Štědrý den v 21.30 už 194 nejede.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { firstCall, fmtTime, stopCall } from '../../src/transit/schedule';

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const at = (h: number, m = 0) => h * 3600 + m * 60;
const calls = (short: string, stop: string, date: Date, sec: number) => routes.filter((r) => r.short === short).flatMap((r) => r.variants.flatMap((v) => v.stops.flatMap((s, i) => s.name === stop ? [stopCall(r, v, i, date, sec)] : [])));
const eve = new Date(2026, 11, 24, 12);

describe('odjezdy na označníku', () => {
  it('po posledním spoji ohlásí první ranní', () => {
    const late = calls('194', 'Staroměstské náměstí', eve, at(21, 30)), first = firstCall(late, at(21, 30))!;
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((c) => !c.running)).toBe(true);
    expect(first.tomorrow).toBe(true);
    // PID: po Štědrém dni začíná denní provoz 25. 12. až asi v 7.00
    expect(first.time).toBeGreaterThanOrEqual(at(7)); expect(first.time).toBeLessThan(at(7, 30));
    expect(fmtTime(first.time)).toMatch(/^7:\d\d$/);
  });

  it('ve dne jede, před prvním spojem ještě ne', () => {
    expect(calls('194', 'Staroměstské náměstí', eve, at(12)).every((c) => c.running && c.every === 900)).toBe(true);
    const early = calls('194', 'Staroměstské náměstí', eve, at(3));
    expect(early.some((c) => c.running)).toBe(false);
    expect(firstCall(early, at(3))!.tomorrow).toBe(false);
  });

  it('linka přes půlnoc a noční tramvaj na Štědrý den', () => {
    const v = { span: [at(4, 50), at(24, 30)] as [number, number], stops: [{ t: 0 }, { t: 600 }] as never, headwaySec: 600 };
    const r = { short: '9', mode: 'tram' } as const;
    expect(stopCall(r, v, 1, new Date(2026, 0, 14), at(0, 35)).running).toBe(true);
    expect(stopCall(r, v, 0, new Date(2026, 0, 14), at(0, 35)).running).toBe(false);
    expect(stopCall({ short: '97', mode: 'tram' }, { ...v, span: [at(24), at(28)] }, 0, eve, at(21, 30))).toMatchObject({ running: true, every: 1200 });
  });
});
