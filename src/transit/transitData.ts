import { RAIL_STEP } from './railOffset.mjs';
import type { MetroStation, TransitData, TransitHours, TransitRoute, TransitSeason, TransitVariant } from '../data/types';

type Direction = TransitVariant['dir'];
type Entrances = MetroStation['entrances'];
type Rail = Pick<TransitVariant, 'tunnels' | 'railOff'> & { id: string; dir: Direction };
type FerryStop = Omit<TransitVariant['stops'][number], 'id' | 'name' | 't'> & { t: number };
type FerryGeometry = {
  id: string;
  variants: (Pick<TransitVariant, 'dir' | 'shape' | 'length' | 'runSec'> & { stops: FerryStop[] })[];
};
type FerrySchedule = { id: string; hours: TransitHours; season?: TransitSeason } &
  ({ short: string; long: string; headwaySec: number; pierNames: string[] } | { short?: never });
type Osm = { rail: Rail[]; metro: { id: string; entrances: Entrances }[]; ferries: FerryGeometry[] };

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6;
const nonnegative = (v: unknown): v is number => num(v) && v >= 0;
const positive = (v: unknown): v is number => num(v) && v > 0;
const DAY = 86400;
const dir = (v: unknown): v is Direction => v === 0 || v === 1;
const array = <T>(v: unknown, element: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(element);
const pair = (v: unknown): v is [number, number] => array(v, num) && v.length === 2;
const span = (v: unknown): v is [number, number] => pair(v) && v[0] >= 0 && v[0] <= v[1];
const point = (v: unknown): v is Entrances[number] => object(v) && num(v.x) && num(v.z) && (v.name === undefined || text(v.name));
const stop = (v: unknown): v is FerryStop => object(v) &&
  num(v.x) && num(v.z) && nonnegative(v.s) && nonnegative(v.t);
function geometry(v: unknown): v is FerryGeometry['variants'][number] {
  if (!object(v)) return false;
  const { dir: d, shape, length, runSec, stops } = v;
  if (!(dir(d) && array(shape, num) && shape.length >= 4 && shape.length % 2 === 0 &&
    positive(length) && positive(runSec) && array(stops, stop) && stops.length >= 2)) return false;
  // Staničení i časy zastávek jsou nezáporné a v pořadí cesty; konec cesty odpovídá době trasy.
  return stops[stops.length - 1].s <= length + 0.1 &&
    stops[stops.length - 1].t === runSec &&
    stops.every((s, i) => i === 0 || (s.s > stops[i - 1].s && s.t > stops[i - 1].t));
}

function knots(v: unknown): v is number[] {
  return array(v, num) && v.length >= 4 && v.length % 2 === 0 && v[0] === 0 &&
    v.every((n, i) => i % 2 ? Math.abs(n) <= 15 : i === 0 || n > v[i - 2]);
}
const rail = (v: unknown): v is Rail => object(v) && text(v.id) && dir(v.dir) &&
  (v.tunnels === undefined || array(v.tunnels, span)) && (v.railOff === undefined || knots(v.railOff));

const sameFeed = (v: unknown, base: TransitData): v is Record<string, unknown> => object(v) &&
  v.feedVersion === base.feedVersion && v.serviceDate === base.serviceDate;

function validOsm(v: unknown, base: TransitData): v is Osm {
  if (!sameFeed(v, base) || !array(v.rail, rail)) return false;
  const lengths = new Map(base.routes.filter(r => r.mode === 'rail').flatMap(r => r.variants.map(v => {
    let length = 0;
    for (let i = 2; i < v.shape.length; i += 2) length += Math.hypot(v.shape[i] - v.shape[i - 2], v.shape[i + 1] - v.shape[i - 1]);
    return [JSON.stringify([r.id, v.dir]), length] as const;
  })));
  const seenRail = new Set<string>();
  const railOk = v.rail.every(r => {
    const key = JSON.stringify([r.id, r.dir]);
    if (seenRail.has(key) || !lengths.has(key)) return false;
    seenRail.add(key);
    if (r.tunnels === undefined && r.railOff === undefined) return false;
    const length = lengths.get(key)!;
    return (r.railOff === undefined || Math.abs(r.railOff[r.railOff.length - 2] - length) <= RAIL_STEP + 0.1) &&
      (r.tunnels === undefined || r.tunnels.every(([start, end], i, ranges) => start < end && end <= length + 0.1 &&
        (i === 0 || start >= ranges[i - 1][1])));
  });
  if (!railOk || seenRail.size !== lengths.size) return false;
  const metroIds = new Set(base.metroStations.map(s => s.id)), seenMetro = new Set<string>();
  const metroOk = Array.isArray(v.metro) && v.metro.every(s => {
    if (!object(s) || !text(s.id) || !metroIds.has(s.id) || seenMetro.has(s.id)) return false;
    const entrances = s.entrances;
    if (!array(entrances, point) || entrances.length === 0) return false;
    seenMetro.add(s.id);
    return true;
  });
  const seenFerry = new Set<string>();
  const ferriesOk = Array.isArray(v.ferries) && v.ferries.every(f => {
    if (!object(f) || !text(f.id) || seenFerry.has(f.id)) return false;
    const variants = f.variants;
    if (!array(variants, geometry) || variants.length !== 2 || variants[0].dir === variants[1].dir) return false;
    seenFerry.add(f.id);
    return true;
  });
  return metroOk && ferriesOk;
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function monthDay(v: unknown): v is string {
  if (!text(v)) return false;
  const match = /^(\d{2})-(\d{2})$/.exec(v);
  if (!match) return false;
  const month = Number(match[1]), day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}
function season(v: unknown): v is TransitSeason {
  return object(v) && monthDay(v.from) && monthDay(v.to);
}
/** Provozní doba: rozsahy konečné, nezáporné, ve správném pořadí a nejvýš jeden den (i přes půlnoc). */
const hoursSpan = (v: unknown): v is [number, number] => span(v) && v[1] <= v[0] + DAY;
function hours(v: unknown): v is TransitHours {
  if (!object(v)) return false;
  const { weekday, weekend, endByMonth } = v;
  if (!hoursSpan(weekday) || !hoursSpan(weekend)) return false;
  if (endByMonth === undefined) return true;
  if (!array(endByMonth, nonnegative) || endByMonth.length !== 12) return false;
  const minStart = Math.min(weekday[0], weekend[0]);
  const maxStart = Math.max(weekday[0], weekend[0]);
  return endByMonth.every(end => end >= maxStart && end <= minStart + DAY);
}
function schedule(v: unknown): v is FerrySchedule {
  if (!object(v) || !text(v.id)) return false;
  const { hours: h, season: s, short, long, headwaySec, pierNames } = v;
  if (!hours(h) || (s !== undefined && !season(s))) return false;
  if (short === undefined) return true;
  if (!text(short) || !text(long) || !Number.isInteger(headwaySec) || !positive(headwaySec) ||
    !array(pierNames, text) || pierNames.length < 2) return false;
  const [from, to] = h.weekday;
  return from + Math.round(headwaySec / 2) <= to;
}

/** Sezónní rozpisy musí být kompatibilní s feedem, pokrýt všechny GTFS přívozy a syntetické linky uvést celé. */
function validFerryFile(v: unknown, base: TransitData): v is { routes: FerrySchedule[] } {
  if (!sameFeed(v, base)) return false;
  const routes = v.routes;
  if (!array(routes, schedule)) return false;
  const baseFerry = new Set(base.routes.filter(r => r.mode === 'ferry').map(r => r.id));
  const seen = new Set<string>();
  for (const s of routes) {
    if (seen.has(s.id)) return false;
    seen.add(s.id);
    if (baseFerry.has(s.id) ? s.short !== undefined : s.short === undefined) return false;
  }
  return [...baseFerry].every(id => seen.has(id));
}

/** Spojí licenčně oddělené soubory až v paměti. Chybný, neúplný nebo nekompatibilní doplněk se zahodí celý. */
export function mergeTransitData(base: TransitData, osmFile?: unknown, ferryFile?: unknown): TransitData {
  let osm = validOsm(osmFile, base) ? osmFile : undefined;
  let ferryOk = false;
  let schedules: FerrySchedule[] = [];
  if (validFerryFile(ferryFile, base)) {
    ferryOk = true;
    schedules = ferryFile.routes;
  }
  if (osm && ferryOk) {
    const baseFerry = new Set(base.routes.filter(r => r.mode === 'ferry').map(r => r.id));
    const synthetic = new Map(schedules.filter(s => !baseFerry.has(s.id)).map(s => [s.id, s]));
    const geometries = new Map(osm.ferries.map(f => [f.id, f]));
    // Když jedna strana chybí nebo si počty zastávek neodpovídají, nezůstane napůl použitá syntetická linka.
    if (osm.ferries.some(f => !synthetic.has(f.id))) schedules = [];
    if (osm.ferries.some(f => {
      const s = synthetic.get(f.id);
      return !!s && s.short !== undefined && f.variants.some(v => v.stops.length !== s.pierNames.length);
    })) osm = undefined;
    if ([...synthetic.keys()].some(id => !geometries.has(id))) osm = undefined;
  }
  const metro = new Map(osm?.metro.map(s => [s.id, s.entrances]));
  const offsets = new Map(osm?.rail.map(r => [JSON.stringify([r.id, r.dir]), r]));
  const ferries = new Map(schedules.map(s => [s.id, s]));
  const routes = base.routes.map(r => {
    if (r.mode === 'rail') return { ...r, variants: r.variants.map(v => {
      const ext = offsets.get(JSON.stringify([r.id, v.dir]));
      return ext ? {
        ...v,
        ...(ext.tunnels ? { tunnels: ext.tunnels } : {}),
        ...(ext.railOff ? { railOff: ext.railOff } : {}),
      } : v;
    }) };
    const f = r.mode === 'ferry' ? ferries.get(r.id) : undefined;
    return f ? { ...r, ...(f.season ? { season: f.season } : {}), hours: f.hours } : r;
  });

  // Sezónní linku mimo feed lze postavit jen z rozpisu PID i geometrie s přístavišti.
  const gtfsIds = new Set(base.routes.map(r => r.id));
  const synthetic: TransitRoute[] = [];
  for (const { id, variants } of osm?.ferries ?? []) {
    const f = ferries.get(id);
    if (!f?.short || gtfsIds.has(id) || variants.some(v => v.stops.length !== f.pierNames.length)) continue;
    synthetic.push({
      id, short: f.short, long: f.long, mode: 'ferry', color: '#00B3CB', textColor: '#000000',
      synthetic: true, ...(f.season ? { season: f.season } : {}), hours: f.hours,
      variants: variants.map(({ dir, shape, length, stops: geometryStops, runSec }) => {
        const names = dir === 0 ? f.pierNames : [...f.pierNames].reverse();
        const headsign = names[names.length - 1];
        const stops = geometryStops.map(({ s, x, z, t }, i) => ({ id: `${f.short}-${names[i]}`, name: names[i], s, x, z, t }));
        const [h0, h1] = f.hours.weekday, hw = f.headwaySec;
        const deps = [];
        for (let d = h0 + (dir === 0 ? 0 : Math.round(hw / 2)); d <= h1; d += hw) deps.push(d);
        return { dir, headsign, shape, length, stops, runSec, headwaySec: hw, deps,
          ...(deps.length ? { span: [deps[0], deps[deps.length - 1]] as [number, number] } : {}) };
      }),
    });
  }

  // Pipeline řadí podle UTF-8 (#221); hra zachová dosavadní české a číselné pořadí
  // (pořadí linek ovlivňuje i sestavení kolejí a vznik vozů).
  const collator = new Intl.Collator('cs', { numeric: true });
  const compare = collator.compare;
  const modeOrder = { metro: 0, tram: 1, funicular: 2, ferry: 3, trolleybus: 4, bus: 5, rail: 6 };
  routes.push(...synthetic);
  routes.sort((a, b) => modeOrder[a.mode] - modeOrder[b.mode] || compare(a.short, b.short));
  const metroStations = base.metroStations.map(s => {
    const entrances = !s.entrances.length ? metro.get(s.id) : undefined;
    return entrances ? { ...s, entrances } : s;
  }).sort((a, b) => compare(a.name, b.name));
  const railStations = base.railStations?.map(s => ({
    ...s,
    lines: [...s.lines].sort(compare),
    departures: [...s.departures].sort((a, b) => a[0] - b[0] || compare(a[1], b[1])),
  })).sort((a, b) => compare(a.name, b.name));
  return { ...base, routes, metroStations, ...(railStations ? { railStations } : {}) };
}
