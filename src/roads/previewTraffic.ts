// Průběžné pruhy v náhledu s Blankou. Pruhy číslujeme zprava ve směru jízdy.
// V Troji přibývá zprava pruh od Trojského mostu (OSM placement=right_of:1);
// na Patočkově vede větev od okruhu do levého pruhu.
import { EDGE, WAY } from '../data/roadCodec.mjs';
import type { RoadGraph } from './RoadGraph';

const MERGES = [
  { exit: 302406273, right: 302406330, left: 179858562, lanes: [1, 2] },
  { exit: 147394866, right: 60808015, left: 58743818, lanes: [1, 1] },
];

export interface PreviewMerge {
  exit: number;
  firstLane: number;
}

export function previewMerges(g: RoadGraph, enabled: boolean): ReadonlyMap<number, PreviewMerge> {
  const d = g.d, result = new Map<number, PreviewMerge>();
  if (!enabled) return result;
  const { edges, ways } = d;
  const forward = (e: number) => (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) === EDGE.CAR_F;
  for (const { exit, right, left, lanes } of MERGES) {
    const wExit = ways.id.indexOf(exit);
    if (ways.lanes[wExit] !== lanes[0] + lanes[1]) continue;
    for (let e = 0; e < edges.way.length; e++) {
      if (edges.way[e] !== wExit || !forward(e)) continue;
      const n = edges.a[e];
      let r = -1, l = -1, exits = 0;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
        const a = g.adjEdge[k], w = edges.way[a];
        if (g.allowed(a, edges.a[a] === n, 'car')) exits++;
        if (edges.b[a] !== n || !forward(a)) continue;
        if (ways.id[w] === right && ways.lanes[w] === lanes[0]) r = a;
        if (ways.id[w] === left && ways.lanes[w] === lanes[1]) l = a;
      }
      if (r < 0 || l < 0 || exits !== 1) continue;
      result.set(r, { exit: e, firstLane: 0 });
      result.set(l, { exit: e, firstLane: lanes[0] });
    }
  }
  return result;
}

/** Před uzlem se střed pruhu plynule srovná s pruhem na společné vozovce. */
export function mergeLateral(from: number, to: number, remaining: number): number {
  const t = Math.max(0, Math.min(1, 1 - remaining / 45));
  return from + (to - from) * t * t * (3 - 2 * t);
}

/** Větve Malovanky bez pokračování vedou do dosud nevloženého tunelového napojení.
 * Ponecháme silnici i navigační graf; AI nesmí končit ve společném hrdle dvou větví. */
export function previewOrphanRamps(g: RoadGraph, enabled: boolean): ReadonlySet<number> {
  const blocked = new Set<number>();
  if (!enabled) return blocked;
  const { d } = g, { edges, ways } = d;
  const nodes: number[] = [];
  const hasExit = (node: number, publicRoad: boolean) => {
    for (let i = g.adjStart[node]; i < g.adjStart[node + 1]; i++) {
      const o = g.adjEdge[i];
      if (!blocked.has(o) && (publicRoad || ways.flags[edges.way[o]] & WAY.AI) &&
          g.allowed(o, edges.a[o] === node, 'car')) return true;
    }
    return false;
  };
  const incomingRamp = (e: number) =>
    (edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) === EDGE.CAR_F && g.className(e) === 'trunk_link';
  const block = (e: number) => { blocked.add(e); nodes.push(edges.a[e]); };
  const ends = [];
  for (let e = 0; e < edges.way.length; e++) {
    const id = ways.id[edges.way[e]];
    if ((id === 198091430 || id === 1561747875) && incomingRamp(e) && !hasExit(edges.b[e], true)) ends.push(e);
  }
  for (const e of ends) block(e);
  // Zachovat odbočení, která ještě někam vedou. Jinak by se fronta jen přesunula na předchozí hranu rampy.
  while (nodes.length) {
    const n = nodes.pop()!;
    if (hasExit(n, false)) continue;
    for (let i = g.adjStart[n]; i < g.adjStart[n + 1]; i++) {
      const e = g.adjEdge[i];
      if (edges.b[e] === n && !blocked.has(e) && incomingRamp(e)) block(e);
    }
  }
  return blocked;
}
