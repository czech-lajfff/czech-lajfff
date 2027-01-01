import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData, TransitRoute } from '../../src/data/types';
import { TransitNet } from '../../src/auto/autoTravel';
import { metroPlanner } from '../../src/transit/metroRoutes';
import { holidayMetroEvery, holidayNightBus, holidayNightEvery } from '../../src/transit/holidayService';
import { isNightRoute, lineRunning, nightTramDepartures, stopCall } from '../../src/transit/schedule';

const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const route = (short: string) => data.routes.find((r) => r.short === short)!;
const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);
const at = (h: number, m = 0) => h * 3600 + m * 60;
const eve = day(2026, 12, 31), newYear = day(2027, 1, 1);
const runs = (r: TransitRoute, d: Date, sec: number) => lineRunning(r, r.variants[0], d, sec, Math.floor(sec / 3600));
const call = (r: TransitRoute, d: Date, sec: number) => stopCall(r, r.variants[0], 1, d, sec);

describe('sváteční provoz PID o Silvestru 2026', () => {
  const nine = route('9'), night = route('91');

  it('denní tramvaj po 22. hodině dojede a do sedmé ranní nevyjíždí', () => {
    expect(runs(nine, eve, at(21, 30))).toBe(true);
    expect(runs(nine, eve, at(23, 30))).toBe(false);
    expect(call(nine, eve, at(23, 30)).running).toBe(false);
    for (const sec of [at(0, 30), at(5, 15), at(6, 45)]) {
      expect(runs(nine, newYear, sec)).toBe(false);
      expect(call(nine, newYear, sec).running).toBe(false);
    }
    expect(runs(nine, newYear, at(7, 30))).toBe(true);
    // tabule po konci i ráno ukáže první spoj od sedmi
    const off = nine.variants[0].stops[1].t!;
    expect(call(nine, eve, at(23, 30)).first).toBe(at(7) + off);
    expect(call(nine, newYear, at(5, 15)).first).toBe(at(7) + off);
  });

  it('všechny denní linky kolem konce a začátku provozu: tabule neslibuje, co nejede', () => {
    for (const r of data.routes.filter((r) => (r.mode === 'tram' || r.mode === 'bus') && !isNightRoute(r) && !r.season && !r.hours)) {
      for (const v of r.variants) for (const [d, sec] of [[eve, at(23, 30)], [newYear, at(0, 15)], [newYear, at(4, 45)], [newYear, at(6, 0)]] as const) {
        expect(stopCall(r, v, 0, d, sec).running, `${r.short} ${sec}`).toBe(false);
      }
    }
  });

  it('obyčejný den je beze změny', () => {
    const d = day(2026, 12, 15);
    for (const sec of [at(0, 30), at(5, 15), at(12), at(23, 30)]) {
      const v = nine.variants[0];
      expect(call(nine, d, sec).first).toBe(v.span![0] + v.stops[1].t!);
      expect(call(nine, d, sec).last).toBe(v.span![1] + v.stops[1].t!);
    }
  });

  it('noční tramvaj jede od 22 h po 15 minutách a od 3:30 po 20 minutách do 7 h', () => {
    expect(runs(night, eve, at(22, 30))).toBe(true);
    expect(runs(night, newYear, at(6, 0))).toBe(true);
    expect(call(night, eve, at(23)).every).toBe(15 * 60);
    expect(call(night, newYear, at(6)).every).toBe(20 * 60);
    const deps = nightTramDepartures(night.variants[0].deps!, newYear, at(1));
    expect(deps.slice(0, 3)).toEqual([at(22), at(22, 15), at(22, 30)]);
    expect(deps.at(-1)).toBeLessThanOrEqual(24 * 3600 + at(7));
    expect(holidayNightEvery(newYear, at(7, 30))).toBeNull();
  });

  it('noční autobusy od 2:30 do 7 h a metro po 10 minutách po půlnoci', () => {
    expect(holidayNightBus(newYear, at(1))).toBe(false);
    expect(holidayNightBus(newYear, at(6))).toBe(true);
    expect(holidayMetroEvery(newYear, at(1))).toBe(10 * 60);
    expect(holidayMetroEvery(day(2026, 12, 24), at(19))).toBe(20 * 60);
    expect(holidayMetroEvery(day(2026, 12, 15), at(19))).toBeNull();
  });

  it('Štědrý den: denní linky od 18 h nevyjíždějí a ráno 25. 12. začínají v sedm', () => {
    expect(runs(nine, day(2026, 12, 24), at(19, 30))).toBe(false);
    expect(runs(nine, day(2026, 12, 25), at(5, 15))).toBe(false);
    expect(runs(night, day(2026, 12, 24), at(19, 30))).toBe(true);
  });

  it('plánovač samostatného života nabídne noční autobus v 6 h a metro po půlnoci', () => {
    const net = new TransitNet(data), ride = (short: string, sec: string) => {
      const v = route(short).variants[0];
      return net.ride(v.stops[0], v.stops[v.stops.length - 1], Date.parse(`2027-01-01T${sec}+01:00`));
    };
    expect(ride('901', '06:00:00')).not.toBeNull();
    expect(ride('A', '01:00:00')).not.toBeNull();
  });

  it('poslední metro na Nový rok vyjíždí v obou plánovačích tak, aby do 2.30 dojelo', () => {
    const net = new TransitNet(data), v = route('A').variants[0], last = at(2, 30) - v.runSec;
    const line = { route: route('A'), variant: v, night: false };
    const depart = (sec: number) => (net as unknown as { departure(l: unknown, i: number, ms: number): number | null })
      .departure(line, 0, Date.parse('2027-01-01T00:00:00+01:00') + sec * 1000);
    expect(depart(last - 60)).toBe(Date.parse('2027-01-01T00:00:00+01:00') + last * 1000);
    const next = depart(at(2, 25));
    expect(next === null || next >= Date.parse('2027-01-01T04:00:00+01:00')).toBe(true);
    const station = (name: string) => data.metroStations.find((s) => s.name === name)!;
    const from = station(v.stops[0].name), to = station(v.stops[v.stops.length - 1].name);
    expect(metroPlanner(data, last - 60, newYear)(from, to)).not.toBeNull();
    expect(metroPlanner(data, at(2, 25), newYear)(from, to)).toBeNull();
  });
});
