import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { TransitData } from '../../src/data/types';
import { mergeTransitData } from '../../src/transit/transitData';

const read = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8'));
const base = read('transit.json') as TransitData, osm = read('transit-osm.json'), ferries = read('transit-ferries.json');
const ferryWithSeason = (season: unknown) => ({
  ...ferries,
  routes: ferries.routes.map((r: Record<string, unknown>) => ({ ...r, season })),
});

describe('spojení doplňků MHD bez jednoho ze souborů', () => {
  it('bez transit-osm: vlaky mají výchozí posun bez tunelů, metro drží GTFS vstupy a syntetická P5 chybí', () => {
    const merged = mergeTransitData(base, null, ferries);
    const rails = merged.routes.filter(r => r.mode === 'rail');
    expect(rails.length).toBeGreaterThan(0);
    expect(rails.every(r => r.variants.every(v => v.railOff === undefined && v.tunnels === undefined))).toBe(true);
    expect(merged.metroStations.length).toBeGreaterThan(0);
    expect(merged.metroStations.every(s => s.entrances.length > 0)).toBe(true);
    expect(merged.routes.some(r => r.synthetic)).toBe(false);
    expect(merged.routes.filter(r => r.mode === 'ferry').map(r => r.short).sort()).toEqual(['P1', 'P2']);
    expect(merged.routes.find(r => r.id === 'L1801')?.hours).toEqual(ferries.routes.find((r: { id: string }) => r.id === 'L1801').hours);
  });

  it('bez transit-ferries: P1/P2 zůstanou z GTFS bez hours, P5 chybí, kolejová data z OSM zůstanou', () => {
    const merged = mergeTransitData(base, osm, null);
    expect(merged.routes.some(r => r.synthetic)).toBe(false);
    expect(merged.routes.filter(r => r.mode === 'ferry').map(r => r.short).sort()).toEqual(['P1', 'P2']);
    expect(merged.routes.find(r => r.id === 'L1801')?.hours).toBeUndefined();
    expect(merged.routes.some(r => r.mode === 'rail' && r.variants.some(v => v.railOff))).toBe(true);
    expect(merged.routes.some(r => r.mode === 'rail' && r.variants.some(v => v.tunnels))).toBe(true);
  });

  it('poškozený nebo neúplný transit-osm se odmítne celý', () => {
    const fallback = mergeTransitData(base, null, ferries);
    expect(mergeTransitData(base, { ...osm, rail: osm.rail.slice(0, -1) }, ferries)).toEqual(fallback);
    expect(mergeTransitData(base, { ...osm, rail: [...osm.rail, osm.rail[0]] }, ferries)).toEqual(fallback);
    expect(mergeTransitData(base, { ...osm, ferries: [] }, ferries)).toEqual(fallback);
    expect(mergeTransitData(base, { ...osm, metro: [{ id: base.metroStations[0].id, entrances: [] }] }, ferries)).toEqual(fallback);
  });

  it('poškozený nebo neúplný transit-ferries se odmítne celý', () => {
    const fallback = mergeTransitData(base, osm, null);
    expect(mergeTransitData(base, osm, { ...ferries, routes: ferries.routes.slice(0, -1) })).toEqual(fallback);
    expect(mergeTransitData(base, osm, { ...ferries, routes: ferries.routes.filter((r: { id: string }) => r.id !== 'F-P5') })).toEqual(fallback);
    expect(mergeTransitData(base, osm, { ...ferries, routes: ferries.routes.map((r: Record<string, unknown>, i: number) => i === 0 ? { ...r, hours: undefined } : r) })).toEqual(fallback);
    expect(mergeTransitData(base, osm, { ...ferries, routes: [...ferries.routes, ferries.routes[0]] })).toEqual(fallback);
  });

  it.each([
    ['99-99', { from: '99-99', to: '99-99' }],
    ['31. 2.', { from: '02-31', to: '11-01' }],
    ['konec bez začátku', { to: '11-01' }],
    ['začátek bez konce', { from: '03-21' }],
    ['neplatný měsíc', { from: '13-01', to: '11-01' }],
    ['neplatný den', { from: '03-21', to: '11-32' }],
  ])('neplatná sezóna (%s) odmítne celý transit-ferries', (_defect, season) => {
    const fallback = mergeTransitData(base, osm, null);
    expect(mergeTransitData(base, osm, ferryWithSeason(season))).toEqual(fallback);
  });

  it('záporné staničení zastávky P5 (s = -100 m) odmítne celý transit-osm', () => {
    const bad = structuredClone(osm);
    bad.ferries[0].variants[0].stops[0].s = -100;
    expect(mergeTransitData(base, bad, ferries)).toEqual(mergeTransitData(base, null, ferries));
  });

  it('záporný červnový konec provozu (-1 s) odmítne celý transit-ferries', () => {
    const bad = structuredClone(ferries);
    bad.routes[0].hours.endByMonth[5] = -1;
    expect(mergeTransitData(base, osm, bad)).toEqual(mergeTransitData(base, osm, null));
  });

  it('čas poslední zastávky 3600 s při jízdní době 207 s odmítne celý transit-osm', () => {
    const bad = structuredClone(osm);
    bad.ferries[0].variants[0].stops[2].t = 3600;
    expect(mergeTransitData(base, bad, ferries)).toEqual(mergeTransitData(base, null, ferries));
  });

  it('červnový konec provozu 999999 s odmítne celý transit-ferries', () => {
    const bad = structuredClone(ferries);
    bad.routes[0].hours.endByMonth[5] = 999999;
    expect(mergeTransitData(base, osm, bad)).toEqual(mergeTransitData(base, osm, null));
  });

  it('headwaySec 999999 bez odjezdu v protisměru odmítne celý transit-ferries', () => {
    const bad = structuredClone(ferries);
    bad.routes[0].headwaySec = 999999;
    expect(mergeTransitData(base, osm, bad)).toEqual(mergeTransitData(base, osm, null));
  });

  it('platný provoz přes půlnoc projde a zůstane beze změny', () => {
    const late = structuredClone(ferries);
    const p5 = late.routes.find((r: { id: string }) => r.id === 'F-P5')!;
    p5.hours = {
      weekday: [20 * 3600, 26 * 3600],
      weekend: [20 * 3600, 26 * 3600],
      endByMonth: Array(12).fill(26 * 3600),
    };
    const merged = mergeTransitData(base, osm, late);
    expect(merged.routes.find((r) => r.id === 'F-P5')?.hours).toEqual(p5.hours);
  });

  it.each([
    ['staničení zastávek mimo pořadí', (o: typeof osm) => {
      const stops = o.ferries[0].variants[0].stops;
      [stops[1].s, stops[2].s] = [stops[2].s, stops[1].s];
    }],
    ['staničení za koncem trasy', (o: typeof osm) => {
      const v = o.ferries[0].variants[0];
      v.stops[2].s = v.length + 1;
    }],
    ['záporný offset zastávky', (o: typeof osm) => {
      o.ferries[0].variants[0].stops[1].t = -1;
    }],
    ['offsety zastávek mimo pořadí', (o: typeof osm) => {
      const stops = o.ferries[0].variants[0].stops;
      stops[1].t = 207;
      stops[2].t = 39;
    }],
    ['staničení kolejí mimo pořadí', (o: typeof osm) => {
      const knots = o.rail.find((r: { railOff?: number[] }) => r.railOff)!.railOff!;
      knots[2] = 0;
    }],
    ['záporný začátek tunelu', (o: typeof osm) => {
      const tunnel = o.rail.find((r: { tunnels?: [number, number][] }) => r.tunnels)!.tunnels![0];
      tunnel[0] = -1;
    }],
  ])('neplatná čísla transit-osm (%s) odmítnou celý doplněk', (_defect, mutate) => {
    const bad = structuredClone(osm);
    mutate(bad);
    expect(mergeTransitData(base, bad, ferries)).toEqual(mergeTransitData(base, null, ferries));
  });

  it.each([
    ['záporný začátek pracovního dne', (f: typeof ferries) => {
      f.routes[0].hours.weekday[0] = -1;
    }],
    ['konec pracovního dne před začátkem', (f: typeof ferries) => {
      f.routes[0].hours.weekday = [68400, 28800];
    }],
    ['záporný konec víkendu', (f: typeof ferries) => {
      f.routes[0].hours.weekend[1] = -1;
    }],
    ['konec víkendu před začátkem', (f: typeof ferries) => {
      f.routes[0].hours.weekend = [68400, 28800];
    }],
    ['endByMonth před začátkem provozu', (f: typeof ferries) => {
      f.routes[0].hours.endByMonth[0] = 0;
    }],
    ['endByMonth s nesprávným počtem měsíců', (f: typeof ferries) => {
      f.routes[0].hours.endByMonth = f.routes[0].hours.endByMonth.slice(0, 11);
    }],
    ['neceločíselný headway', (f: typeof ferries) => {
      f.routes[0].headwaySec = 1200.5;
    }],
    ['nulový headway', (f: typeof ferries) => {
      f.routes[0].headwaySec = 0;
    }],
  ])('neplatná čísla transit-ferries (%s) odmítnou celý doplněk', (_defect, mutate) => {
    const bad = structuredClone(ferries);
    mutate(bad as never);
    expect(mergeTransitData(base, osm, bad)).toEqual(mergeTransitData(base, osm, null));
  });

  it('vydaná data projdou a všechny sledované číselné hodnoty zůstanou platné', () => {
    const merged = mergeTransitData(base, osm, ferries);
    expect(merged.routes.length).toBe(base.routes.length + 1);
    expect(merged.routes.filter(r => r.synthetic).map(r => r.id)).toEqual(['F-P5']);
    for (const route of merged.routes) {
      for (const variant of route.variants) {
        for (const key of ['length', 'runSec', 'headwaySec'] as const) {
          expect(Number.isFinite(variant[key]) && variant[key] > 0, `${route.id}/${variant.dir}/${key}`).toBe(true);
        }
        for (let i = 0; i < variant.stops.length; i++) {
          const stop = variant.stops[i];
          expect(stop.s >= 0 && (i === 0 || stop.s > variant.stops[i - 1].s), `${route.id}/${variant.dir}/s`).toBe(true);
          if (stop.t !== undefined) {
            expect(stop.t >= 0 && (i === 0 || stop.t >= variant.stops[i - 1].t!), `${route.id}/${variant.dir}/t`).toBe(true);
          }
        }
        if (variant.span) {
          expect(variant.span[0] >= 0 && variant.span[0] <= variant.span[1], `${route.id}/${variant.dir}/span`).toBe(true);
        }
        const deps = variant.deps ?? [];
        expect(deps.every((d, i) => Number.isFinite(d) && d >= 0 && (i === 0 || d >= deps[i - 1])), `${route.id}/${variant.dir}/deps`).toBe(true);
      }
      if (route.hours) {
        for (const key of ['weekday', 'weekend'] as const) {
          const [from, to] = route.hours[key];
          expect(Number.isFinite(from) && Number.isFinite(to) && 0 <= from && from <= to, `${route.id}/${key}`).toBe(true);
        }
        if (route.hours.endByMonth) {
          expect(route.hours.endByMonth).toHaveLength(12);
          const start = Math.max(route.hours.weekday[0], route.hours.weekend[0]);
          expect(route.hours.endByMonth.every(v => Number.isFinite(v) && v >= start), `${route.id}/endByMonth`).toBe(true);
        }
      }
      if (route.mode === 'rail') {
        for (const variant of route.variants) {
          if (variant.railOff) {
            expect(variant.railOff.every((v, i) => Number.isFinite(v) && (i % 2 ? Math.abs(v) <= 15 :
              i === 0 ? v === 0 : v > variant.railOff![i - 2])), `${route.id}/${variant.dir}/railOff`).toBe(true);
          }
          if (variant.tunnels) {
            expect(variant.tunnels.every(([a, b], i, all) => Number.isFinite(a) && Number.isFinite(b) && a >= 0 && a <= b &&
              (i === 0 || a >= all[i - 1][1])), `${route.id}/${variant.dir}/tunnels`).toBe(true);
          }
        }
      }
    }
    const p5 = merged.routes.find(r => r.id === 'F-P5')!;
    for (const variant of p5.variants) {
      expect(variant.deps!.length).toBeGreaterThan(0);
      expect(variant.span).toEqual([variant.deps![0], variant.deps!.at(-1)]);
    }
  });
});
