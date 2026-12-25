import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { Metro } from '../../src/transit/Metro';
import { metroPlanner, nearestStation, tripSeconds } from '../../src/transit/metroRoutes';
import { stationSearch } from '../../src/ui/metroMenu';

const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const stations = data.metroStations;
const station = (name: string) => stations.find(s => s.name === name)!;

describe('nabídka metra', () => {
  it('nabídne všech 43 stanic z každé jiné, včetně přestupů a poslední zastávky', () => {
    const plan = metroPlanner(data, 12 * 3600);
    expect(stations).toHaveLength(43);
    for (const from of stations) for (const to of stations) {
      const trip = plan(from, to);
      if (from === to) { expect(trip).toBeNull(); continue; }
      expect(trip?.stops.at(-1), from.name + ' → ' + to.name).toBe(to.name);
      expect(trip!.wait).toBeGreaterThanOrEqual(0);
      expect(trip!.ride).toBeGreaterThan(0);
      expect(from.lines).toContain(trip!.lines[0]);
      expect(to.lines).toContain(trip!.lines[1]);
      if (trip!.transfer) expect(trip!.stops.filter(s => s === trip!.transfer)).toHaveLength(1);
    }
  });

  it('bere dobu ze správného směru a odhaduje čekání z intervalu', () => {
    const plan = metroPlanner(data, 12 * 3600);
    const a = station('Můstek'), b = station('Národní třída');
    expect(plan(a, b)).toMatchObject({ ride: 85, approximate: true, lines: ['B', 'B'], walk: 0 });
    expect(plan(b, a)).toMatchObject({ ride: 70, approximate: true, lines: ['B', 'B'] });
  });

  it('u konkrétních odjezdů započte oba posuny, přesun a nejbližší dosažitelný přípoj', () => {
    const routes = data.routes.filter(r => r.mode === 'metro').map(r => ({
      ...r, variants: r.variants.map(v => ({
        ...v, deps: r.short === 'B' ? [43190 - 775, 43210 - 775] : [43519 - 580, 43600 - 580],
      })),
    }));
    const plan = metroPlanner({ routes, metroStations: stations }, 43200);
    const a = station('Národní třída'), hub = station('Můstek'), b = station('Staroměstská');
    expect(plan(a, hub)).toMatchObject({ wait: 10, ride: 70, approximate: false });
    const trip = plan(a, b)!;
    expect(trip).toMatchObject({ wait: 90, walk: 240, ride: 170, lines: ['B', 'A'], transfer: hub.name, stops: [hub.name, b.name] });
    expect(tripSeconds(trip)).toBe(500);
    expect(metroPlanner({ routes, metroStations: stations }, 43211)(a, b)).toBeNull();
  });

  it('po půlnoci nepřeskočí zmeškaný přípoj na příští den', () => {
    const a = station('Národní třída'), b = station('Můstek');
    expect(metroPlanner(data, 10)(a, b)).toBeTruthy();
    expect(metroPlanner(data, 11)(a, b)).toBeNull();
    expect(metroPlanner(data, 10)(a, station('Roztyly'))).toBeNull();
    expect(metroPlanner(data, 11, new Date(2026, 11, 31))(a, b)).toBeNull();
    expect(metroPlanner(data, 11, new Date(2027, 0, 1))(a, b)).toBeTruthy();
    expect(metroPlanner(data, 3600)(a, b)).toBeNull();
    expect(metroPlanner(data, 3600, new Date(2027, 0, 1))(a, b)).toBeTruthy();
    expect(metroPlanner(data, 9001, new Date(2027, 0, 1))(a, b)).toBeNull();
  });

  it('hledá bez diakritiky a doporučuje nejbližší vchod jen při zadaném cíli', () => {
    expect(stations.filter(s => stationSearch(s.name).includes(stationSearch(' MUSTEK ')))).toEqual([station('Můstek')]);
    expect(nearestStation(stations, null)).toBeUndefined();
    expect(nearestStation(stations, station('Anděl').entrances[0])).toBe(station('Anděl'));
  });

  it('zkontroluje skutečnou platnost jen jednou při nástupu před zatmavením i s přestupem', () => {
    const hasValidTicket = vi.fn(() => true);
    const fade = vi.fn();
    const metro = Object.assign(Object.create(Metro.prototype), { ctx: { economy: { hasValidTicket }, fade } });
    const a = station('Národní třída'), b = station('Dejvická');
    const trip = metroPlanner(data, 43200)(a, b)!;
    expect(trip.transfer).toBe('Můstek');
    metro.start(a, b, trip);
    expect(hasValidTicket).toHaveBeenCalledOnce();
    expect(fade).toHaveBeenCalledOnce();
    expect(hasValidTicket.mock.invocationCallOrder[0]).toBeLessThan(fade.mock.invocationCallOrder[0]);
  });
});
