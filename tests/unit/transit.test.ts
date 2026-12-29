// Provoz MHD (větev E): sezónnost přívozů, noční provoz, metro v noci, výběr linek pro řidiče tramvaje,
// omezení rychlosti a bodování. Kontrola commitnutých dat transit.json (vlaky, přívozy, noční linky, trolejbusy).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TransitData, TransitRoute } from '../../src/data/types';
import { mergeTransitData } from '../../src/transit/transitData';
import { Transit } from '../../src/transit/Transit';
import { arrivalHeight } from '../../src/transit/arrivalHeight';
import {
  fmtTime, inSeason, inSpan, isNightPeriod, isNightRoute, isWeekendOrHoliday, isWeekendNight, metroOpen, nextDepartures,
  nightBusActive, nightTramDepartures, routeHours, routeStatus, serviceDayDate, variantActive, waitFor,
  driverLines, curveLimit, radius3, driverTimetable, stopScore, driverPay, SWITCH_LIMIT,
} from '../../src/transit/schedule';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => JSON.parse(readFileSync(path.join(ROOT, 'public/data', file), 'utf8'));
const published = read('transit.json') as TransitData;
const data = mergeTransitData(published, read('transit-osm.json'), read('transit-ferries.json'));
const H = 3600;
const date = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

const ferry = (over: Partial<TransitRoute> = {}): TransitRoute => ({
  id: 'F-P5', short: 'P5', long: 'Císařská louka – Kotevní – Výtoň', mode: 'ferry', color: '#00B3CB', textColor: '#000000',
  season: { from: '03-21', to: '11-01' },
  hours: { weekday: [8 * H, 19 * H], weekend: [8 * H, 19 * H], endByMonth: [19, 19, 19, 20, 21, 21, 21, 21, 20, 19, 19, 19].map((h) => h * H) },
  variants: [{ dir: 0, headsign: 'Výtoň', shape: [0, 0, 100, 0], length: 100, stops: [], headwaySec: 1200, runSec: 300 }],
  ...over,
});

describe('sezónnost přívozů', () => {
  it('sezóna 21. 3. – 1. 11. včetně krajních dnů', () => {
    const s = { from: '03-21', to: '11-01' };
    expect(inSeason(s, date(2026, 3, 20))).toBe(false);
    expect(inSeason(s, date(2026, 3, 21))).toBe(true);
    expect(inSeason(s, date(2026, 7, 15))).toBe(true);
    expect(inSeason(s, date(2026, 11, 1))).toBe(true);
    expect(inSeason(s, date(2026, 11, 2))).toBe(false);
    expect(inSeason(s, date(2026, 12, 1))).toBe(false);
    expect(inSeason(undefined, date(2026, 12, 1))).toBe(true); // celoroční
  });
  it('sezóna přes přelom roku', () => {
    const s = { from: '11-28', to: '01-06' };
    expect(inSeason(s, date(2026, 12, 24))).toBe(true);
    expect(inSeason(s, date(2027, 1, 3))).toBe(true);
    expect(inSeason(s, date(2027, 2, 1))).toBe(false);
  });
  it('mimo sezónu přívoz nejezdí a zastávka to oznámí', () => {
    const st = routeStatus(ferry(), date(2026, 12, 1), 12 * H);
    expect(st.running).toBe(false);
    expect(st.reason).toContain('mimo sezónu');
    expect(st.reason).toContain('21. 3.');
  });
  it('v sezóně jezdí jen v provozní době, konec podle denního světla', () => {
    const r = ferry();
    expect(routeStatus(r, date(2026, 7, 15), 12 * H).running).toBe(true);
    expect(routeStatus(r, date(2026, 7, 15), 20.5 * H).running).toBe(true); // červenec do 21:00
    expect(routeStatus(r, date(2026, 10, 15), 20.5 * H).running).toBe(false); // říjen do 19:00
    expect(routeStatus(r, date(2026, 7, 15), 7 * H).reason).toContain('8:00–21:00');
    expect(routeHours(r, date(2026, 4, 10))).toEqual([8 * H, 20 * H]);
  });
  it('celoroční P2: víkend začíná později', () => {
    const p2 = ferry({ short: 'P2', season: undefined, hours: { weekday: [19500, 79200], weekend: [23400, 79200] } });
    expect(routeStatus(p2, date(2026, 12, 2), 6 * H).running).toBe(true); // středa
    expect(routeStatus(p2, date(2026, 12, 5), 6 * H).running).toBe(false); // sobota od 6:30
    expect(routeStatus(p2, date(2026, 12, 5), 7 * H).running).toBe(true);
  });
  it('o státním svátku platí víkendová provozní doba, i když připadne na všední den', () => {
    const p1 = data.routes.find((r) => r.short === 'P1')!, p2 = data.routes.find((r) => r.short === 'P2')!;
    // úterý 17. 11., Velikonoční pondělí 6. 4. a 1. 5. 2026
    for (const day of [date(2026, 11, 17), date(2026, 4, 6), date(2026, 5, 1)]) {
      expect(isWeekendOrHoliday(day)).toBe(true);
      expect(routeHours(p1, day)).toEqual([24300, 72000]);
      expect(routeHours(p2, day)).toEqual([23400, 79200]);
    }
    expect(routeStatus(p1, date(2026, 11, 17), 6 * H).running).toBe(false);
    expect(routeStatus(p1, date(2026, 11, 17), 6 * H).reason).toContain('6:45–20:00');
    expect(routeStatus(p1, date(2026, 11, 17), 7 * H).running).toBe(true);
    expect(routeStatus(p2, date(2026, 11, 17), 6 * H).running).toBe(false);
    expect(routeStatus(p2, date(2026, 11, 17), 6.5 * H).running).toBe(true);
    // běžné úterý zůstává pracovní řád
    expect(isWeekendOrHoliday(date(2026, 11, 10))).toBe(false);
    expect(routeHours(p1, date(2026, 11, 10))).toEqual([19500, 72000]);
    expect(routeStatus(p2, date(2026, 11, 10), 6 * H).running).toBe(true);
  });
  it('na Štědrý den končí přívozy P1 i P2 poslední plavbou v 18:00 (vydaný transit.json)', () => {
    const p1 = data.routes.find((r) => r.short === 'P1')!, p2 = data.routes.find((r) => r.short === 'P2')!;
    const dec24 = date(2026, 12, 24);
    expect(routeHours(p1, dec24)).toEqual([24300, 18 * H]);
    expect(routeHours(p2, dec24)).toEqual([23400, 18 * H]);
    expect(routeStatus(p1, dec24, 18 * H + 1).running).toBe(false);
    expect(routeStatus(p2, dec24, 18 * H + 1).running).toBe(false);
  });
});

describe('noční provoz', () => {
  it('noční období 0:00–4:30', () => {
    expect(isNightPeriod(0)).toBe(true);
    expect(isNightPeriod(4 * H + 29 * 60)).toBe(true);
    expect(isNightPeriod(4.5 * H)).toBe(false);
    expect(isNightPeriod(23 * H)).toBe(false);
    expect(isNightPeriod(86400 + 2 * H)).toBe(true);
  });
  it('span přes půlnoc', () => {
    expect(inSpan(1 * H, 23.9 * H, 28.5 * H)).toBe(true);
    expect(inSpan(23.95 * H, 23.9 * H, 28.5 * H)).toBe(true);
    expect(inSpan(12 * H, 23.9 * H, 28.5 * H)).toBe(false);
    expect(inSpan(0.5 * H, 5 * H, 24.6 * H)).toBe(true); // denní tramvaj dojíždí po půlnoci
    expect(inSpan(2 * H, 5 * H, 24.6 * H)).toBe(false);
  });
  it('podle dat: noční tramvaje 91–99 jezdí jen v noci, denní v noci ne', () => {
    const night = data.routes.filter((r) => r.mode === 'tram' && r.night);
    expect(night.map((r) => r.short)).toEqual(expect.arrayContaining(['91', '92', '93', '94', '95', '96', '97', '98', '99']));
    for (const r of night) {
      expect(isNightRoute(r)).toBe(true);
      expect(r.variants.some((v) => variantActive(v, 2 * H))).toBe(true);
      expect(r.variants.some((v) => variantActive(v, 12 * H))).toBe(false);
    }
    const day = data.routes.filter((r) => r.mode === 'tram' && !r.night);
    expect(day.length).toBeGreaterThan(20);
    for (const r of day) {
      expect(r.variants.every((v) => variantActive(v, 2.5 * H) === false)).toBe(true);
      expect(r.variants.some((v) => variantActive(v, 12 * H))).toBe(true);
    }
  });
  it('noční autobusy 9xx jsou v datech, mají odjezdy a interval', () => {
    const nb = data.routes.filter((r) => r.mode === 'bus' && r.night);
    expect(nb.length).toBeGreaterThan(5);
    for (const r of nb) for (const v of r.variants) {
      expect(v.deps?.length).toBeGreaterThan(0);
      expect(variantActive(v, 12 * H)).toBe(false);
      // městské noční linky (90x, 91x) jezdí celou noc
      if (v.deps!.length >= 3) expect(variantActive(v, 2.5 * H)).toBe(true);
    }
  });
  it('1. 1. 2027 vyjíždějí noční autobusy až kolem 2:30 (vydaný transit.json)', () => {
    const newYear = date(2027, 1, 1);
    const buses = data.routes.filter((r) => r.mode === 'bus' && isNightRoute(r));
    const active = (d: Date, sec: number) =>
      buses.filter((r) => r.variants.some((v) => nightBusActive(v, d, sec) === true)).length;
    expect(active(newYear, 0.5 * H)).toBe(0);
    expect(active(newYear, 2.5 * H)).toBeGreaterThanOrEqual(7);
    expect(active(date(2026, 12, 31), 0.5 * H)).toBeGreaterThan(0);
    expect(active(date(2028, 1, 1), 0.5 * H)).toBeGreaterThan(0);
  });
  it('na Štědrý den 2026 jezdí noční tramvaje od 18:00 do 7:00 (vydaný transit.json)', () => {
    const eve = date(2026, 12, 24);
    const sec = 18.5 * H;
    const night = data.routes.filter((r) => r.mode === 'tram' && r.night);
    let rows = 0;
    for (const route of night) for (const v of route.variants) {
      const deps = nightTramDepartures(v.deps!, eve, sec);
      expect(deps[0]).toBe(18 * H);
      expect(deps.at(-1)).toBe(24 * H + 7 * H);
      expect(deps.every((d, i) => i === 0 || d - deps[i - 1] === 20 * 60)).toBe(true);
      const i = v.stops.findIndex((s) => s.name === 'Lazarská');
      if (i < 0 || i === v.stops.length - 1) continue;
      const next = nextDepartures(deps, sec, 2, v.stops[i].t ?? 0).filter((d) => waitFor(d % 86400, sec) < 2 * 3600);
      expect(next.length, `${route.short}/${v.dir}`).toBeGreaterThan(0);
      rows++;
    }
    expect(rows).toBeGreaterThanOrEqual(9);
    expect(nightTramDepartures(night[0].variants[0].deps!, date(2026, 12, 25), 0.5 * H)[0]).toBe(18 * H);
    expect(nightTramDepartures(night[0].variants[0].deps!, eve, 17.5 * H)).toEqual(night[0].variants[0].deps);
    let html = '', options = 0;
    const fake = Object.create(Transit.prototype) as {
      ctx: { time: { seconds: number; date: Date }; hud: { dialog: (title: string, body: string, opts: unknown[]) => void } };
      lines: { route: TransitRoute; variant: TransitRoute['variants'][number] }[];
      nightBoard: (stop: string) => void;
    };
    fake.ctx = {
      time: { seconds: sec, date: eve },
      hud: { dialog: (_title, body, opts) => { html = body; options = opts.length; } },
    };
    fake.lines = night.map((route) => route.variants.map((variant) => ({ route, variant }))).flat();
    fake.nightBoard('Lazarská');
    expect(html).toContain('<tr>');
    expect(html).not.toContain('Žádné odjezdy');
    expect(html).toMatch(/1[89]:\d\d/);
    expect(options).toBeGreaterThanOrEqual(8);
  });
  it('metro v noci nejezdí', () => {
    expect(metroOpen(data, 12 * H).open).toBe(true);
    expect(metroOpen(data, 2 * H).open).toBe(false);
    expect(metroOpen(data, 3.5 * H).open).toBe(false);
    expect(metroOpen(data, 6 * H).open).toBe(true);
    expect(metroOpen({ routes: [] }, 2 * H).open).toBe(false); // záložní provozní doba
  });
  it('na Silvestra 2026 je metro prodloužené přibližně do 2:30 dne 1. 1. 2027 (vydaný transit.json)', () => {
    const newYear = date(2027, 1, 1);
    const open = metroOpen(published, 1.25 * H, newYear);
    expect(open.open).toBe(true);
    expect(fmtTime(open.last)).toBe('2:30');
    expect(metroOpen(published, 1.25 * H).open).toBe(false); // běžný řád bez data
    expect(metroOpen(published, 1.25 * H, date(2026, 12, 31)).open).toBe(false);
    expect(metroOpen(published, 1.25 * H, date(2027, 1, 2)).open).toBe(false);
    expect(metroOpen(published, 2.5 * H + 60, newYear).open).toBe(false);
  });
  it('noční linky staví na Lazarské', () => {
    const viaHub = data.routes.filter((r) => r.mode === 'tram' && r.night && r.variants.some((v) => v.stops.some((s) => s.name === 'Lazarská')));
    expect(viaHub.length).toBeGreaterThanOrEqual(8);
  });
  it('noční tramvaje 91–99 mají v pátek a sobotu v noci 20minutový takt, po půlnoci patří předchozímu dni', () => {
    const base = [24 * H, 24.5 * H, 25 * H, 25.5 * H, 26 * H];
    const weekend = [24 * H, 24 * H + 1200, 24 * H + 2400, 24 * H + 3600, 24 * H + 4800, 24 * H + 6000, 26 * H];
    expect(nightTramDepartures(base, date(2026, 12, 4), 23.5 * H)).toEqual(weekend); // pátek večer
    expect(nightTramDepartures(base, date(2026, 12, 5), 0.5 * H)).toEqual(weekend); // sobota po půlnoci = páteční noc
    expect(nightTramDepartures(base, date(2026, 12, 5), 23.5 * H)).toEqual(weekend); // sobota večer
    expect(nightTramDepartures(base, date(2026, 12, 6), 0.5 * H)).toEqual(weekend); // neděle po půlnoci = sobotní noc
    expect(nightTramDepartures(base, date(2026, 12, 6), 23.5 * H)).toEqual(base); // nedělní noc do pondělí
    expect(nightTramDepartures(base, date(2026, 12, 7), 0.5 * H)).toEqual(base); // pondělí po půlnoci = nedělní noc
    expect(serviceDayDate(date(2026, 12, 7), 0.5 * H).getDay()).toBe(0);
    expect(isWeekendNight(date(2026, 12, 5), 0.5 * H)).toBe(true);
    expect(isWeekendNight(date(2026, 12, 6), 0.5 * H)).toBe(true);
    expect(isWeekendNight(date(2026, 12, 7), 0.5 * H)).toBe(false);
  });
  it('služební den nočních linek drží přes přechod na letní i zimní čas', () => {
    const base = [24 * H, 24.5 * H, 25 * H, 25.5 * H, 26 * H];
    const weekend = [24 * H, 24 * H + 1200, 24 * H + 2400, 24 * H + 3600, 24 * H + 4800, 24 * H + 6000, 26 * H];
    expect(nightTramDepartures(base, date(2026, 3, 29), 3.5 * H)).toEqual(weekend); // neděle po jarním přechodu = sobota
    expect(nightTramDepartures(base, date(2026, 10, 25), 2.5 * H)).toEqual(weekend); // neděle v opakované hodině = sobota
    expect(nightTramDepartures(base, date(2026, 10, 26), 0.5 * H)).toEqual(base); // pondělí po zimním přechodu = neděle
  });
  it('noční tabule v sobotu 00:31 nabídne 20minutové odjezdy, data 91 drží první spoj a krok 20 min', () => {
    const base = [24 * H, 24.5 * H, 25 * H, 25.5 * H, 26 * H];
    const sat = nightTramDepartures(base, date(2026, 12, 5), 0.5 * H);
    expect(nextDepartures(sat, 1900, 2)).toEqual([2400, 3600]);
    const v = data.routes.find((r) => r.short === '91')!.variants[0];
    const fri = nightTramDepartures(v.deps!, date(2026, 12, 4), 23.5 * H);
    expect(fri[0]).toBe(v.deps![0]);
    expect(fri.at(-1)!).toBeLessThanOrEqual(v.deps!.at(-1)!);
    expect(fri.at(-1)! % (24 * H)).toBeLessThanOrEqual(4 * H + 18 * 60); // poslední spoj linky 91 v datech je 4:18
    for (let i = 1; i < fri.length; i++) expect(fri[i] - fri[i - 1]).toBe(1200);
    expect(nightTramDepartures(v.deps!, date(2026, 12, 2), 23.5 * H)).toEqual(v.deps);
    for (const r of data.routes.filter((r) => r.mode === 'tram' && r.night)) for (const variant of r.variants) {
      const weekend = nightTramDepartures(variant.deps!, date(2026, 12, 4), 23.5 * H);
      expect(weekend[0]).toBe(variant.deps![0]);
      expect(weekend.at(-1)!).toBeLessThanOrEqual(variant.deps!.at(-1)!);
      for (let i = 1; i < weekend.length; i++) expect(weekend[i] - weekend[i - 1]).toBe(1200);
    }
  });
});

describe('odjezdy', () => {
  it('nejbližší odjezdy i přes půlnoc', () => {
    const deps = [23 * H, 23.5 * H, 24 * H, 24.5 * H, 25 * H];
    expect(nextDepartures(deps, 23.2 * H, 2)).toEqual([23.5 * H, 24 * H]);
    expect(nextDepartures(deps, 0.2 * H, 2)).toEqual([0.5 * H, 1 * H]);
    expect(nextDepartures(deps, 23.2 * H, 2, 120)).toEqual([23.5 * H + 120, 24 * H + 120]);
    expect(waitFor(0.5 * H, 23.5 * H)).toBe(1 * H);
  });
});

describe('data: vlaky, přívozy, trolejbusy', () => {
  it('nádraží s odjezdy (hlavní, Masarykovo, Smíchov, Holešovice, Libeň, Vysočany)', () => {
    const names = (data.railStations ?? []).map((s) => s.name);
    for (const n of ['Praha hlavní nádraží', 'Praha Masarykovo nádr.', 'Praha-Smíchov', 'Praha-Holešovice', 'Praha-Libeň', 'Praha-Vysočany']) expect(names).toContain(n);
    for (const s of data.railStations!) {
      expect(s.departures.length).toBeGreaterThan(0);
      for (let i = 1; i < s.departures.length; i++) expect(s.departures[i][0]).toBeGreaterThanOrEqual(s.departures[i - 1][0]);
    }
  });
  it('linky S a R po GTFS shape, s tunely z OSM', () => {
    const rail = data.routes.filter((r) => r.mode === 'rail');
    expect(rail.every((r) => /^[SR]\d+$/.test(r.short))).toBe(true);
    expect(rail.map((r) => r.short)).toEqual(expect.arrayContaining(['S1', 'S4', 'S7', 'S9']));
    expect(rail.some((r) => r.variants.some((v) => v.tunnels?.length))).toBe(true);
  });
  it('přívozy P1, P2 celoročně, P5 sezónně; P3 zrušen', () => {
    const f = Object.fromEntries(data.routes.filter((r) => r.mode === 'ferry').map((r) => [r.short, r]));
    expect(Object.keys(f).sort()).toEqual(['P1', 'P2', 'P5']);
    expect(f.P2.season).toBeUndefined();
    expect(f.P5.season).toEqual({ from: '03-21', to: '11-01' });
    expect(f.P5.variants[0].stops.map((s) => s.name)).toEqual(['Císařská louka', 'Kotevní', 'Výtoň']);
  });
  it('trolejbusy 51, 52, 53, 58 (59 končí u okraje mapy)', () => {
    expect(data.routes.filter((r) => r.mode === 'trolleybus').map((r) => r.short)).toEqual(['51', '52', '53', '58']);
  });
});

describe('řidič tramvaje', () => {
  const mk = (short: string, nStops: number, length: number, mode = 'tram', night = false) => ({
    route: { short, mode: mode as TransitRoute['mode'], night },
    variant: { stops: Array.from({ length: nStops }, (_, i) => ({ id: `${i}`, name: `${i}`, s: i, x: 0, z: 0 })), length, dir: 0 as const },
  });
  it('výběr linek: preferované denní tramvaje, bez nočních a krátkých', () => {
    const lines = [mk('5', 12, 6000), mk('22', 10, 5000), mk('97', 20, 9000, 'tram', true), mk('17', 4, 3000), mk('B', 10, 8000, 'metro'), mk('11', 15, 7000)];
    expect(driverLines(lines).map((l) => l.route.short)).toEqual(['22', '11', '5']);
  });
  it('podle dat lze řídit 22', () => {
    const lines = data.routes.flatMap((r) => r.variants.map((variant) => ({ route: r, variant })));
    expect(driverLines(lines)[0].route.short).toBe('22');
  });
  it('omezení rychlosti v obloucích a výhybkách', () => {
    expect(curveLimit(Infinity) * 3.6).toBeCloseTo(50);
    expect(curveLimit(20) * 3.6).toBeCloseTo(15);
    expect(curveLimit(100) * 3.6).toBeCloseTo(30);
    expect(SWITCH_LIMIT * 3.6).toBeCloseTo(15);
    expect(radius3(-10, 0, 0, 0, 10, 0)).toBe(Infinity);
    expect(radius3(-25, 0, 0, 25, 25, 0)).toBeCloseTo(25);
  });
  it('jízdní řád a bodování', () => {
    expect(driverTimetable([0, 75, 300])).toEqual([0, 22, 64]);
    expect(driverTimetable([0, 75, 300], 1)).toEqual([0, 42]);
    expect(stopScore(0, 0)).toBe(100);
    expect(stopScore(35, 0)).toBe(50);
    expect(stopScore(-35, 0)).toBe(30); // náskok horší než zpoždění
    expect(stopScore(0, 8)).toBe(50);
    expect(stopScore(90, 0)).toBe(0);
    expect(driverPay(0, 100, 0)).toBe(0);
    expect(driverPay(10, 100, 0)).toBe(550);
    expect(driverPay(10, 50, 1000)).toBe(0);
  });
});

describe('vstupy metra: jen blízké (#115)', () => {
  it('compactNear vrací indexy do poloměru ve 3D a přepíše výstupní pole', async () => {
    const { compactNear, ENTRANCE_DIST } = await import('../../src/transit/Metro');
    const list = [{ x: 0, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }, { x: 0, y: 0, z: -399 }, { x: 500, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
    const out = [7, 7, 7, 7, 7, 7];
    expect(compactNear(list, 0, 2, 0, ENTRANCE_DIST, out)).toEqual([0, 1, 2, 4]);
    expect(out).toEqual([0, 1, 2, 4]);
    // z letadla ve 450 m nad zemí žádný
    expect(compactNear(list, 0, 450, 0, ENTRANCE_DIST)).toEqual([]);
  });
});

describe('vozidlo MHD na mostě', () => {
  // most ve výšce 10 m (x 0–100), pod ním dno řeky v x 20–80, jinak nábřeží ve výšce 6 m; vůz už polohu má
  const placed = (x: number, y: number, flood = false, camX = x) => {
    const mesh = () => ({ visible: true, userData: {} as { roadSeat?: unknown }, position: { x: 0, y, z: 0, set(px: number, py: number, pz: number) { Object.assign(this, { x: px, y: py, z: pz }); } },
      rotation: { x: 0, set(pitch: number) { this.x = pitch; } } });
    const car = { kind: 'bus', s: x, y, placed: true, mesh: mesh(), extra: [mesh()], partLen: 4, gap: 0,
      line: { variant: { tunnels: [] }, track: { length: 100, sample: (s: number) => [s, 0, 0], within: (s: number, px: number, pz: number, r: number) => Math.hypot(s - px, pz) < r } } };
    const groundAt = (gx: number, _z: number, hint = Infinity) => {
      const river = gx > 20 && gx < 80;
      if (10 <= hint + 1.2) return { y: 10, water: false };
      return river ? { y: -2.5, water: true } : { y: 6, water: flood };
    };
    const terrain = { water: { pool: (gx: number) => +(gx > 20 && gx < 80) } };
    const place = (Transit.prototype as unknown as { place(this: unknown, c: unknown, p: unknown): void }).place;
    const host = {
      floorAt: (Transit.prototype as unknown as { floorAt: (x: number, z: number, near: number) => number }).floorAt,
      roadHeight: (x: number, z: number, near: number) => host.floorAt.call(host, x, z, near),
      riding: null, ctx: { terrain, collision: { groundAt, bridges: {} }, camera: { position: { x: camX, y: 12, z: 0 } } },
    };
    place.call(host, car, { x, z: 0 });
    return { y: [car.y, ...[car.mesh, ...car.extra].map((m) => m.position.y)], pitch: car.mesh.rotation.x, seated: !!car.mesh.userData.roadSeat };
  };
  it('poprvé zobrazené uprostřed mostu stojí na mostovce, ne na dně', () => {
    expect(placed(50, 0).y).toEqual([10, 10, 10]);
  });
  it('po příjezdu z ulice zůstane na mostovce', () => {
    expect(placed(50, 8).y).toEqual([10, 10, 10]);
  });
  it('na nábřeží pod mostem zůstane pod mostem', () => {
    expect(placed(15, 5).y).toEqual([6, 6, 6]);
    expect(placed(15, 5, true).y).toEqual([6, 6, 6]);
  });
  it('blízko kamery se autobus posadí a na mostovce drží výšku', () => {
    const near = placed(50, 8, false, 50);
    expect(near.y).toEqual([10, 10, 10]);
    expect(near.seated).toBe(true);
  });
  it('za 60 m od kamery zůstane vůz bez posazení a na mostovce', () => {
    const far = placed(50, 8, false, 50 + 61);
    expect(far.y).toEqual([10, 10, 10]);
    expect(far.seated).toBe(false);
    expect(far.pitch).toBe(0);
  });
});

describe('výška vozu, který se právě objevil', () => {
  // trať po ose x: nájezd 40–60 ze země (0 m) na 20 m, most do 160, sjezd do 180; příčný most ve 20 m nad x 240–260
  const deck = (x: number) => (x >= 40 && x <= 180 ? Math.min(20, x - 40, 180 - x) : x >= 240 && x <= 260 ? 20 : null);
  const floor = (x: number, _z: number, near: number) => { const d = deck(x); return d !== null && d <= near + 1.2 ? d : 0; };
  const track = (length: number, from = 0) => ({ length, sample: (s: number): [number, number, number] => [from + s, 0, 0] });
  const at = (s: number, tunnel?: (s: number) => boolean) => arrivalHeight(track(300), s, deck, floor, tunnel);
  it('uprostřed dlouhého mostu nad souší je na mostovce, ne pod mostem', () => {
    expect([50, 60, 100, 150, 175].map(s => at(s))).toEqual([10, 20, 20, 20, 5]);
  });
  it('pod příčným mostem a mimo mosty zůstane na zemi', () => {
    expect([10, 200, 245, 250, 259].map(s => at(s))).toEqual([0, 0, 0, 0, 0]);
  });
  it('trať začínající na mostě se dohledá od druhého konce', () => {
    expect(arrivalHeight(track(150, 100), 10, deck, floor)).toBe(20);
  });
  it('neurčí výšku přes tunel ani na trati, která je celá na mostě', () => {
    expect(at(50, () => true)).toBeUndefined();
    expect(arrivalHeight(track(40, 100), 10, deck, floor)).toBeUndefined();
  });
});

it('Další zastávka je dostupná jen mezi zastávkami před konečnou', () => {
  const transit = Object.create(Transit.prototype) as Transit;
  transit.riding = null;
  expect(transit.canSkipStop).toBe(false);
  const car = { dwell: 0.1, next: 1, line: { stopS: [0, 100] } };
  transit.riding = car as NonNullable<Transit['riding']>;
  expect(transit.canSkipStop).toBe(false);
  car.dwell = 0;
  expect(transit.canSkipStop).toBe(true);
  car.next = 2;
  expect(transit.canSkipStop).toBe(false);
});
