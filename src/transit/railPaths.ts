// Jízdní cesty vlaků ve stanici po skutečných kolejích (data tools/build-rail-yards.ts). Kolej linky je odhad: data PID ji neuvádějí.
import type { TransitRoute, TransitVariant } from '../data/types';
import { RAIL_OFFSET_DEFAULT } from './railOffset.mjs';
import { offsetPolyline, railTrack } from './trackGeom';
import data from './railPaths.json';

/** z trasy nahradí body `from`–`to` cestou `path`; `add` = o kolik se tím trasa prodlouží (m) */
interface YardLine { path: number; from: number; to: number; add: number }
const YARDS: readonly { paths: number[][]; lines: Record<string, YardLine> }[] = data.yards;

/** Trasa vlaku s kolejemi nádraží a tunely posunutými o rozdíl délky. */
export function yardTrack(route: string, dir: number, p: number[], tunnels?: [number, number][]): { p: number[]; tunnels?: [number, number][] } {
  for (const { paths, lines } of YARDS) {
    const line = lines[`${route}|${dir}`];
    if (!line) continue;
    const { path, from, to, add } = line, n = p.length / 2;
    let s = 0;
    for (let i = 1; i <= from; i++) s += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
    const shift = (v: number) => (v > s ? Math.max(s, v + add) : v);
    return {
      p: [...p.slice(0, from * 2), ...paths[path], ...p.slice((to === n - 1 ? n : to + 1) * 2)],
      tunnels: tunnels?.map(([a, b]) => [shift(a), shift(b)]),
    };
  }
  return { p, tunnels };
}

/** Kolej vlaku: osa GTFS posunutá na koleje z OSM, ve stanicích s celým kolejištěm přesně po nich. */
export const trainTrack = ({ id }: Pick<TransitRoute, 'id'>, v: Pick<TransitVariant, 'dir' | 'shape' | 'railOff' | 'tunnels'>) =>
  yardTrack(id, v.dir, v.railOff ? railTrack(v.shape, v.railOff) : offsetPolyline(v.shape, RAIL_OFFSET_DEFAULT), v.tunnels);
