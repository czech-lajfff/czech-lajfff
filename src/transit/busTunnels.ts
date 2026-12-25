// Úseky tras autobusů a trolejbusů v silničních tunelech (tools/build-bus-tunnels.ts, #1408). Trasa z PID je správná, výšku ale nenese:
// bez téhle tabulky by vůz jel po povrchu nad tunelem, linka 145 nad Blankou i skrz domy.
import type { TransitRoute, TransitVariant } from '../data/types';
import table from './busTunnels.json';

export type TunnelSeg = { ax: number; az: number; bx: number; bz: number; tunnel: boolean };
export interface TunnelMap {
  near(x: number, z: number): readonly TunnelSeg[];
  /** je v okruhu `reach` ústí, tedy uzel, kde tunel navazuje na silnici na povrchu? */
  mouth(x: number, z: number, reach: number): boolean;
}
/** krok po trase, dosah osy cesty, nejkratší tunel (kratší podjezd by vůz jen problikl) a vzdálenost trasy od ústí, kterým smí vjet (m) */
const STEP = 2, REACH = 15, SHORT = 35, MOUTH = 12;
/** cena vjezdu a výjezdu; o tolik metrů musí být tunel trase v každém kroku blíž než ulice nad ním, aby vyhrál */
const SWITCH = 12, SURFACE = 1;
/** souběžná cesta svírá s trasou nejvýš 25° */
const PARALLEL = Math.cos(25 * Math.PI / 180);

/** Nejlevnější průchod trasy dvěma úrovněmi. Úroveň se mění jen u ústí a v zastávce je vůz vždy na povrchu. */
export function tunnelRanges(track: { length: number; sample(s: number): [number, number, number] }, map: TunnelMap, stops: readonly number[] = []): [number, number][] {
  const from: [number, number][] = [];
  let up = 0, down = Infinity;
  const n = Math.floor(track.length / STEP);
  for (let i = 0; i <= n; i++) {
    const s = i * STEP, [x, z, h] = track.sample(s), fx = Math.sin(h), fz = Math.cos(h);
    let under = Infinity, above = REACH;
    for (const g of map.near(x, z)) {
      const dx = g.bx - g.ax, dz = g.bz - g.az, len = Math.hypot(dx, dz);
      if (!len || Math.abs(dx * fx + dz * fz) < PARALLEL * len) continue;
      const t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / (len * len))), d = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t);
      if (g.tunnel) { if (d < REACH) under = Math.min(under, d); } else above = Math.min(above, d);
    }
    if (stops.some((at) => Math.abs(at - s) <= STEP)) under = Infinity;
    const change = map.mouth(x, z, MOUTH) ? SWITCH : Infinity;
    from.push([down + change < up ? 1 : 0, up + change < down ? 0 : 1]);
    [up, down] = [Math.min(up, down + change) + above, Math.min(down, up + change) + under + SURFACE];
  }
  const out: [number, number][] = [];
  let level = down < up ? 1 : 0;
  for (let i = n; i >= 0; i--) {
    if (level) { const first = out[0]; if (first && first[0] === (i + 1) * STEP) first[0] = i * STEP; else out.unshift([i * STEP, i * STEP]); }
    level = from[i][level];
  }
  return out.filter(([a, b]) => b - a >= SHORT);
}

export const busTunnels = ({ id }: Pick<TransitRoute, 'id'>, { dir }: Pick<TransitVariant, 'dir'>): [number, number][] | undefined =>
  (table as unknown as Record<string, [number, number][]>)[`${id}/${dir}`];

/** Tak daleko od hráče smí vůz u tunelu bez modelu zmizet a zase se objevit (m) a úsek před ústím, kde se to rozhoduje. */
const VEIL = 80, APPROACH = 170;
export interface Veil { hidden: boolean; hold: number }

/**
 * Kreslí se vůz u tunelu bez vymodelovaného ústí? V tunelu ne. Když hráč stojí u ústí, zmizí už cestou k němu a objeví se až dál od hráče.
 * Vůz, který má hráč na očích, před ústím počká (`hold`), dokud hráč neodejde.
 * `gap(s)` je vzdálenost hráče od místa na trase, `was` říká, zda byl vůz schovaný minule.
 */
export function tunnelVeil(ranges: readonly (readonly [number, number])[], s: number, length: number, was: boolean, gap: (s: number) => number): Veil {
  if (ranges.some(([a, b]) => s >= a && s - length <= b)) return { hidden: true, hold: Infinity };
  const away = gap(s);
  if (was && away < VEIL && ranges.some(([a, b]) => s > a - APPROACH && s - length < b + APPROACH)) return { hidden: true, hold: Infinity };
  const next = ranges.find(([a]) => a > s && a - s < APPROACH);
  if (!next || gap(next[0]) >= VEIL) return { hidden: false, hold: Infinity };
  return away >= VEIL ? { hidden: true, hold: Infinity } : { hidden: false, hold: next[0] - 1 };
}
