// Nejkratší cesta ven z ulice zavřené závodem: vůz, kterého uzavírka zastihla, dojede k nejbližší otevřené odbočce.
import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph } from './RoadGraph';

/** dál se cesta ven nehledá (m) */
const REACH = 1500;

/**
 * Metry ze začátku zavřené hrany `edge` do uzlu, ze kterého vede otevřená ulice; Infinity, když žádná v dosahu není.
 * `usable(e, true)` = hrana, po které se smí odjíždět i přes uzavírku, `usable(e, false)` = otevřená ulice.
 */
export function closureExit(g: RoadGraph, edge: number, forward: boolean, usable: (e: number, leaving: boolean) => boolean): number {
  const { edges } = g.d, best = new Map<number, number>(), queue: { e: number; f: boolean; d: number }[] = [{ e: edge, f: forward, d: edges.len[edge] }];
  while (queue.length) {
    let i = 0;
    for (let k = 1; k < queue.length; k++) if (queue[k].d < queue[i].d) i = k;
    const { e, f, d } = queue.splice(i, 1)[0], key = e * 2 + (f ? 1 : 0);
    if (d > REACH) return Infinity;
    if (best.has(key)) continue;
    best.set(key, d);
    const node = f ? edges.b[e] : edges.a[e];
    for (let k = g.adjStart[node]; k < g.adjStart[node + 1]; k++) {
      const next = g.adjEdge[k], fwd = edges.a[next] === node;
      if (next === e || !(edges.flags[next] & (fwd ? EDGE.CAR_F : EDGE.CAR_B)) || !usable(next, true)) continue;
      if (usable(next, false)) return d;
      queue.push({ e: next, f: fwd, d: d + edges.len[next] });
    }
  }
  return Infinity;
}
