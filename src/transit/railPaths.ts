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

/**
 * Mosty nad Vídeňskou u depa Kačerov (OSM 38089413 a 4844971): koleje na deskách leží 8 m od sebe, osy GTFS jen 4 m,
 * takže vlaky jezdily 2–3 m vedle desek a pod nimi po silnici. Směr na východ (+x) jede po jižní koleji, opačný po severní.
 */
const VIDENSKA_EAST = [2402.9, 5789.3, 2437.9, 5784.4, 2460.4, 5780.7, 2481.7, 5776.5, 2501.8, 5771.8, 2511.5, 5768.8, 2534, 5761.2,
  2556.1, 5752.4, 2576.8, 5743, 2596.7, 5732.2, 2620.7, 5716.8, 2635.5, 5706.4, 2649.6, 5694.5, 2663.8, 5681.8, 2680.7, 5663.8];
const VIDENSKA_WEST = [2367.6, 5784.1, 2410.5, 5778.5, 2436.1, 5775, 2460.1, 5770.9, 2480.7, 5766.8, 2499.1, 5762.6, 2509, 5759.9,
  2531.3, 5752.6, 2552.2, 5744.4, 2574.3, 5734.8, 2592.1, 5724.8, 2611.2, 5712.9, 2628.1, 5701.3, 2643.4, 5689.1, 2657.1, 5677.1, 2682, 5650.6];

/** Mosty u Nuselských schodů (OSM 25172641 a 158905790): GTFS vede severní směr 2 m vedle osy desky, vlak z ní spadl na silnici. */
const NUSLE_NORTH = [1100, 2217, 1106.2, 2177.3, 1106.6, 2169.1, 1106.9, 2157.8, 1106.7, 2147, 1104, 2116];
const NUSLE_SOUTH = [1096, 2113, 1098.9, 2139, 1099.3, 2144.7, 1099.5, 2151.6, 1099.6, 2163.8, 1099.3, 2171.8, 1098, 2183];

/** Úsek, kde se trasa přitahuje na koleje desek: obdélník, váha (plná přes mosty, k oběma koncům plynule do nuly)
 * a koleje pro oba směry podle toho, jestli trasa jede kladným směrem osy `axis`. */
const DECK_TRACKS = [
  { minX: 2370, maxX: 2680, minZ: 5640, maxZ: 5820, axis: 0, up: VIDENSKA_EAST, down: VIDENSKA_WEST,
    weight: (x: number, _z: number) => Math.min((x - 2370) / 60, (2680 - x) / 60) },
  { minX: 1080, maxX: 1125, minZ: 2095, maxZ: 2235, axis: 1, up: NUSLE_SOUTH, down: NUSLE_NORTH,
    weight: (_x: number, z: number) => Math.min((z - 2095) / 30, (2235 - z) / 30) },
];

function onDecks(p: number[]): number[] {
  let out = p;
  for (const { minX, maxX, minZ, maxZ, axis, up, down, weight } of DECK_TRACKS) {
    const near = (ax: number, az: number, bx: number, bz: number) =>
      Math.max(ax, bx) > minX && Math.min(ax, bx) < maxX && Math.max(az, bz) > minZ && Math.min(az, bz) < maxZ;
    let any = false;
    const dense = [out[0], out[1]];
    for (let i = 2; i < out.length; i += 2) {
      const ax = out[i - 2], az = out[i - 1], bx = out[i], bz = out[i + 1];
      // v úseku u mostů doplnit body po 6 m, jinak trasu neměnit
      if (near(ax, az, bx, bz)) {
        any = true;
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 6);
        for (let k = 1; k < n; k++) dense.push(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      }
      dense.push(bx, bz);
    }
    if (!any) continue;
    const moved = dense.slice();
    for (let i = 0; i < dense.length; i += 2) {
      const x = dense[i], z = dense[i + 1], w = Math.max(0, Math.min(1, weight(x, z)));
      if (!w || x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const j = i + 2 < dense.length ? i : i - 2;
      const track = dense[j + 2 + axis] > dense[j + axis] ? up : down;
      let best = 6, qx = x, qz = z;
      for (let k = 2; k < track.length; k += 2) {
        const ex = track[k] - track[k - 2], ez = track[k + 1] - track[k - 1];
        const u = Math.max(0, Math.min(1, ((x - track[k - 2]) * ex + (z - track[k - 1]) * ez) / (ex * ex + ez * ez)));
        const cx = track[k - 2] + u * ex, cz = track[k - 1] + u * ez, d = Math.hypot(cx - x, cz - z);
        if (d < best) { best = d; qx = cx; qz = cz; }
      }
      moved[i] = x + (qx - x) * w;
      moved[i + 1] = z + (qz - z) * w;
    }
    out = moved;
  }
  return out;
}

/** Kolej vlaku: osa GTFS posunutá na koleje z OSM, ve stanicích s celým kolejištěm přesně po nich. */
export const trainTrack = ({ id }: Pick<TransitRoute, 'id'>, v: Pick<TransitVariant, 'dir' | 'shape' | 'railOff' | 'tunnels'>) => {
  // až po kolejišti nádraží: jeho napojení počítá s pořadovými čísly bodů trasy
  const track = yardTrack(id, v.dir, v.railOff ? railTrack(v.shape, v.railOff) : offsetPolyline(v.shape, RAIL_OFFSET_DEFAULT), v.tunnels);
  return { p: onDecks(track.p), tunnels: track.tunnels };
};
