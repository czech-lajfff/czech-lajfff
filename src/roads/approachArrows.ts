import { EDGE, WAY, type RoadGraphData } from '../data/roadCodec.mjs';
import { edgePointAt, type SignalStop } from './signals';
import { inferTurns, type LaneProfile, type RoadArrow } from './lanePaint';

/** Malba před stopčárou, ne v sousední ulici: bod i tečna v místě šipky pocházejí z tvaru příjezdu. */
export function approachArrows(d: RoadGraphData, st: SignalStop, edges: number[], p?: LaneProfile): RoadArrow[] {
  const e = st.edge, w = d.edges.way[e], n = d.ways.lanes[w];
  if (!n || n > 7 || d.edges.flags[e] & EDGE.BRIDGE) return [];
  const back = p?.back ?? (d.ways.flags[w] & WAY.ONEWAY ? (st.forward ? 0 : n) : Math.floor(n / 2));
  const count = st.forward ? n - back : back;
  const free = st.forward ? st.s : d.edges.len[e] - st.s;
  if (free < 6 || !count) return [];
  const tagged = p?.turns[st.forward ? 0 : 1];
  const exits: number[] = [];
  if (!tagged) {
    for (const out of edges) {
      const forward = d.edges.a[out] === st.node;
      if (out === e || !(d.edges.flags[out] & (forward ? EDGE.CAR_F : EDGE.CAR_B))) continue;
      const len = d.edges.len[out], s = Math.min(len, 7);
      const q = edgePointAt(d, out, forward ? s : len - s);
      const h = Math.atan2(q.x - d.nodes.x[st.node], q.z - d.nodes.z[st.node]);
      exits.push(Math.atan2(Math.sin(st.h-h), Math.cos(st.h-h)));
    }
  }
  const turns = tagged ? Array.from(tagged, Number) : inferTurns(count, exits);
  const a = edgePointAt(d, e, st.s + (st.forward ? -1 : 1) * Math.min(11, free - 2.5));
  const width = d.ways.w[w], bike = Math.min(1.45, width * 0.15);
  const lo = -width/2 + ((p?.cycle ?? 0) & 1 ? bike : 0), hi = width/2 - ((p?.cycle ?? 0) & 2 ? bike : 0);
  const laneW = (hi - lo) / n;
  return turns.flatMap((bits, i) => {
    const lane = st.forward ? back + i : back - 1 - i;
    if (!bits || (p && (p.bus & (1 << lane)))) return [];
    const u = lo + laneW * (lane + 0.5);
    return [{ x: a.x - Math.cos(a.h)*u, z: a.z + Math.sin(a.h)*u, h: a.h + (st.forward ? 0 : Math.PI), turns: bits, width: laneW }];
  });
}
