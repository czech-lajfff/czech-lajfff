// Tabule, vozy a plánovač berou provoz z jednoho místa: kolem konce a začátku dne se nesmí rozejít.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TransitNet } from '../../src/auto/autoTravel';
import type { TransitData } from '../../src/data/types';
import { isNightRoute, lineRunning, stopCall } from '../../src/transit/schedule';
import { stopDepartures, stopStatus } from '../../src/ui/stopDepartures';

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const day = routes.filter(r => (r.mode === 'tram' || r.mode === 'bus' || r.mode === 'trolleybus') && !isNightRoute(r) && !r.season && !r.hours && !r.synthetic);
const minutes = (from: number, to: number) => Array.from({ length: Math.round((to - from) / 60) + 1 }, (_, i) => from + i * 60);
const times = [...minutes(23.5 * 3600, 24 * 3600 - 60), ...minutes(0, 1800), ...minutes(4.5 * 3600, 5.5 * 3600)];
const dates = [new Date(2026, 11, 16, 12), new Date(2026, 11, 31, 12), new Date(2027, 0, 1, 12)];

describe('provoz denních linek kolem půlnoci a rána', () => {
  it('tabule neslibuje spoj linky, jejíž vozy nevyjely', () => {
    const wrong: string[] = [];
    for (const date of dates) for (const r of day) for (const v of r.variants) {
      for (const i of [0, v.stops.length >> 1, v.stops.length - 2]) for (const sec of times) {
        if (stopCall(r, v, i, date, sec).running && !lineRunning(r, v, date, sec, Math.floor(sec / 3600))) wrong.push(`${r.short} ${v.headsign} ${i} ${sec}`);
      }
    }
    expect(day.length).toBeGreaterThan(50);
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('vůz, který po posledním odjezdu ještě stojí v zastávce, tabule ukáže', () => {
    let checked = 0;
    for (const r of day) for (const v of r.variants) {
      const i = v.stops.length >> 1, call = stopCall(r, v, i, dates[0], 0);
      if (call.last === undefined) continue;
      const sec = (call.last + 30) % 86400, line = { route: r, variant: v, stopS: v.stops.map((_, k) => k * 300) };
      const car = { line, kind: r.mode, s: i * 300, next: i + 1, dwell: 14, stoppedAt: i };
      const traffic = { date: dates[1], cars: [car], closure: { ranges: () => [] }, lineActive: () => lineRunning(r, v, dates[1], sec, Math.floor(sec / 3600)) };
      const status = stopStatus(line as never, i, traffic as never, sec);
      if (!traffic.lineActive()) continue;
      checked++;
      expect(status.call.running, `${r.short} ${v.headsign}`).toBe(true);
      expect(status.waits, `${r.short} ${v.headsign}`).toContain(0);
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('31. 12. ve 23:51:29 stojí dvacítka na Malostranském náměstí a tabule hlásí „přijíždí“', () => {
    const r = routes.find(x => x.short === '20' && x.mode === 'tram')!;
    const v = r.variants.find(x => x.headsign === 'Sídliště Modřany')!;
    const i = v.stops.findIndex(s => s.name === 'Malostranské náměstí'), sec = 23 * 3600 + 51 * 60 + 29;
    const line = { route: r, variant: v, stopS: v.stops.map((_, k) => k * 300) };
    const car = { line, kind: 'tram', s: i * 300, next: i + 1, dwell: 13.67, stoppedAt: i };
    const date = new Date(2026, 11, 31, 12);
    const traffic = { date, cars: [car], closure: { ranges: () => [] }, lineActive: () => lineRunning(r, v, date, sec, 23) };
    expect(stopCall(r, v, i, date, sec).running).toBe(false);
    expect(stopDepartures({ calls: [{ line, i }] } as never, traffic as never, sec)).toBe('20 → Sídliště Modřany · přijíždí');
  });

  it('plánovač nenabídne spoj po posledním odjezdu podle téhož rozpětí', () => {
    const r = routes.find(x => x.short === '20' && x.mode === 'tram')!;
    const v = r.variants.find(x => x.headsign === 'Sídliště Modřany')!;
    const i = v.stops.findIndex(s => s.name === 'Malostranské náměstí'), from = v.stops[i], to = v.stops[i + 2];
    const net = new TransitNet({ routes: [{ ...r, variants: [v] }] });
    const at = (h: number, m: number) => Date.parse(`2026-12-16T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+01:00`);
    expect(net.ride(from, to, at(23, 40))).not.toBeNull();
    expect(net.ride(from, to, at(23, 55))).toBeNull();
  });
});
