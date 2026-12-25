// Trasa tramvaje na skutečné koleji: osa z jízdního řádu posunutá na kolej z OSM, aby kola jela po kreslených
// kolejnicích a protijedoucí vozy se minuly.
import type { TransitRoute, TransitVariant } from '../data/types';
import { TRACK_OFFSET } from './tramClearance';
import { offsetPolyline, railTrack } from './trackGeom';
import SHIFTS_JSON from './tramShifts.json';

/** krok staničení v zápisu (m) */
export const SHIFT_STEP = 4;
/** na kolik dílů metru se posun zapisuje: hrubší zápis by na oblouku posadil kolo vedle kolejnice */
export const SHIFT_PER = 20;
const SHIFTS = SHIFTS_JSON as Record<string, string>, FIRST = 40, SKIP = 92, MAX_STEP = 84, ZERO = 42;
const put = (v: number) => String.fromCharCode(v + FIRST + (v + FIRST >= SKIP ? 1 : 0)), get = (t: string, i: number) => { const c = t.charCodeAt(i); return c - FIRST - (c > SKIP ? 1 : 0); };

/** lomená čára posunu [s0, posun0, …] jako dvojice znaků: počet kroků od minulého bodu a změna posunu v dílech metru SHIFT_PER */
export function packShift(knots: readonly number[]): string {
  let out = '', at = 0, off = 0;
  for (let i = 0; i < knots.length; i += 2) {
    const step = Math.ceil(knots[i] / SHIFT_STEP), to = Math.round(knots[i + 1] * SHIFT_PER), from = at, was = off;
    while (at < step || off !== to || i === 0 && !out) {
      const d = Math.min(MAX_STEP, step - at), aim = at + d === step ? to : Math.round(was + (to - was) * (at + d - from) / (step - from)), m = Math.max(-ZERO, Math.min(ZERO, aim - off));
      out += put(d) + put(m + ZERO); at += d; off += m;
    }
  }
  return out;
}
export function unpackShift(text: string): number[] {
  const out: number[] = [];
  for (let i = 0, s = 0, off = 0; i < text.length; i += 2) { s += get(text, i) * SHIFT_STEP; off += get(text, i + 1) - ZERO; out.push(s, off / SHIFT_PER); }
  return out;
}
export const tramKey = (r: Pick<TransitRoute, 'id'>, v: Pick<TransitVariant, 'dir' | 'headsign' | 'shape'>): string => `${r.id}|${v.dir}|${v.headsign}|${v.shape.length}`;

/** kolej, po které vůz jede; bez dat o koleji pevný posun vpravo od osy */
export function tramTrack(r: Pick<TransitRoute, 'id'>, v: Pick<TransitVariant, 'dir' | 'headsign' | 'shape'>): number[] {
  const knots = SHIFTS[tramKey(r, v)];
  return knots ? railTrack(v.shape, unpackShift(knots)) : offsetPolyline(v.shape, TRACK_OFFSET);
}
