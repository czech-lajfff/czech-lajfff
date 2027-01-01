import type { MetroStation, TransitData, TransitVariant } from '../data/types';
import { metroClosures } from './metroClosures';
import { holidayMetroEvery } from './holidayService';
import { isNewYearMetroDay, metroOpen } from './schedule';

type Network = Pick<TransitData, 'routes' | 'metroStations'>;
export interface MetroTrip {
  lines: [string, string];
  stops: string[];
  passedStops?: number;
  transfer: string | null;
  wait: number;
  walk: number;
  ride: number;
  approximate: boolean;
}

const DAY = 86400;
const WALK = 4 * 60; // odhad přesunu mezi nástupišti, bez čekání na druhý vlak
export const tripSeconds = (trip: MetroTrip) => trip.wait + trip.walk + trip.ride;

function leg(v: TransitVariant, from: string, to: string, ready: number, extended: boolean, every: number | null) {
  const i = v.stops.findIndex(s => s.name === from), j = v.stops.findIndex(s => s.name === to);
  if (i < 0 || j <= i) return null;
  const offset = v.stops[i].t ?? i * 120;
  const end = v.stops[j].t;
  const ride = end == null || end <= offset ? (j - i) * 120 : end - offset;
  const earliest = ready - offset;
  let departure = v.deps?.find(d => d >= earliest);
  let approximate = end == null || end <= offset || v.stops[i].t == null;
  if (departure == null) {
    // V pražském výřezu máme obvykle jen rozpětí a medián intervalu. Poslední odjezd známe.
    const [first, last] = v.span ?? [4.75 * 3600, DAY - v.runSec];
    const limit = extended ? Math.max(last, DAY + 9000 - v.runSec) : last;
    if (earliest > limit || (v.deps?.length && !extended)) return null;
    const step = every ?? (v.headwaySec > 0 ? v.headwaySec : 300);
    departure = Math.min(limit, first + Math.max(0, Math.ceil((earliest - first) / step)) * step);
    approximate = true;
  }
  return { wait: departure + offset - ready, ride, approximate, stops: v.stops.slice(i + 1, j + 1).map(s => s.name) };
}

/** Vždy jeden provozní den. Zmeškaný přípoj po půlnoci nesmí vést na první ranní vlak. */
export function metroPlanner(data: Network, seconds: number, date?: Date) {
  const closed = metroClosures(date, seconds);
  const service = metroOpen(data, seconds, date), every = holidayMetroEvery(date, seconds);
  const now = seconds < service.first ? seconds + DAY : seconds;
  const extended = isNewYearMetroDay(date) && seconds < service.first
    || seconds >= service.first && !!date && date.getFullYear() === 2026 && date.getMonth() === 11 && date.getDate() === 31;
  const lines = data.routes.filter(r => r.mode === 'metro');
  const hubs = data.metroStations.filter(s => s.lines.length > 1 && !closed.has(s.name));

  function direct(line: string, a: MetroStation, b: MetroStation, ready: number) {
    let best = null;
    for (const route of lines) if (route.short === line) for (const v of route.variants) {
      const part = leg(v, a.name, b.name, ready, extended, every);
      if (part && (!best || part.wait + part.ride < best.wait + best.ride)) best = part;
    }
    return best;
  }

  return (from: MetroStation, to: MetroStation): MetroTrip | null => {
    if (!service.open || from.id === to.id || closed.has(from.name) || closed.has(to.name)) return null;
    let best: MetroTrip | null = null;
    for (const a of from.lines) for (const b of to.lines) {
      if (a === b) {
        const part = direct(a, from, to, now);
        if (part && (!best || part.wait + part.ride <= tripSeconds(best))) {
          best = { ...part, lines: [a, b], transfer: null, walk: 0 };
        }
        continue;
      }
      for (const hub of hubs) {
        if (!hub.lines.includes(a) || !hub.lines.includes(b)) continue;
        const first = direct(a, from, hub, now);
        if (!first) continue;
        const second = direct(b, hub, to, now + first.wait + first.ride + WALK);
        if (!second) continue;
        const trip: MetroTrip = {
          lines: [a, b], transfer: hub.name, stops: [...first.stops, ...second.stops],
          wait: first.wait + second.wait, ride: first.ride + second.ride, walk: WALK,
          approximate: true, // přesun mezi nástupišti je vždy odhad
        };
        if (!best || tripSeconds(trip) < tripSeconds(best)) best = trip;
      }
    }
    // Vlak projíždí podle jízdního řádu, ale uzavřenou stanici nehlásí jako zastávku.
    if (best && closed.size) {
      const stops = best.stops.filter(name => !closed.has(name));
      best.passedStops = best.stops.length - stops.length;
      best.stops = stops;
    }
    return best;
  };
}

export function nearestStation(stations: MetroStation[], target?: { x: number; z: number } | null) {
  if (!target) return;
  let nearest: MetroStation | undefined, distance = Infinity;
  for (const s of stations) {
    for (const point of s.entrances.length ? s.entrances : [s]) {
      const d = Math.hypot(point.x - target.x, point.z - target.z);
      if (d < distance) { nearest = s; distance = d; }
    }
  }
  return nearest;
}
