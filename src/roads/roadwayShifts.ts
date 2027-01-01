// Na některých mostech je nakreslená vozovka užší, než odpovídá šířce silnice v grafu, a auta by jela koly za obrubou.
// roadwayShifts.json (npx vite-node tools/build-roadway-shifts.ts) drží příčné posuny pruhů po směru jízdy: záporný
// posun = k ose / doleva, na nájezdech plynule mizí.
import data from './roadwayShifts.json';
import type { RoadGraphData } from '../data/roadCodec.mjs';

export interface RoadwayShift {
  /** OSM id silnice a uzly hrany ve směru jízdy [x, z] */
  way: number; a: number[]; b: number[];
  /** pro každý pruh (0 = pravý krajní) posuny v cm, rovnoměrně od začátku hrany ve směru jízdy po konec */
  lanes: number[][];
}

const key = (way: number, ax: number, az: number, bx: number, bz: number) =>
  `${way}:${Math.round(ax * 10)},${Math.round(az * 10)},${Math.round(bx * 10)},${Math.round(bz * 10)}`;

const cache = new WeakMap<RoadGraphData, Map<number, number[][]>>();

/** posuny podle směrované hrany grafu (hrana × 2, +1 proti směru a → b) */
function index(d: RoadGraphData, rows: readonly RoadwayShift[]): Map<number, number[][]> {
  const byKey = new Map(rows.map((r) => [key(r.way, r.a[0], r.a[1], r.b[0], r.b[1]), r.lanes]));
  const ids = new Set(rows.map((r) => r.way));
  const out = new Map<number, number[][]>();
  const { edges, nodes, ways } = d;
  for (let e = 0; e < edges.way.length; e++) {
    const way = ways.id[edges.way[e]];
    if (!ids.has(way)) continue;
    const a = edges.a[e], b = edges.b[e];
    const forward = byKey.get(key(way, nodes.x[a], nodes.z[a], nodes.x[b], nodes.z[b]));
    const back = byKey.get(key(way, nodes.x[b], nodes.z[b], nodes.x[a], nodes.z[a]));
    if (forward) out.set(e * 2, forward);
    if (back) out.set(e * 2 + 1, back);
  }
  return out;
}

/**
 * Posun středu pruhu (m) na směrované hraně, `rem` = zbývá do konce hrany ve směru jízdy.
 */
export function roadwayShift(d: RoadGraphData, e: number, forward: boolean, lane: number, rem: number, rows: readonly RoadwayShift[] = data): number {
  let map = cache.get(d);
  if (!map) cache.set(d, map = index(d, rows));
  const lanes = map.get(forward ? e * 2 : e * 2 + 1);
  const values = lanes?.[Math.min(lane, lanes.length - 1)];
  if (!values) return 0;
  const len = d.edges.len[e], n = values.length - 1;
  const at = Math.max(0, Math.min(1, len > 0 ? 1 - rem / len : 0)) * n;
  const i = Math.min(n - 1, Math.floor(at));
  return (values[i] + (values[i + 1] - values[i]) * (at - i)) / 100;
}
