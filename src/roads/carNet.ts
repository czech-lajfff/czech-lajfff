// Silnice pro auta seřazené podle uzlů: jednou připravený základ pro hledání vnitřních stopčar (innerStops.ts),
// průjezdné sítě a okruhů (trafficNetwork.ts). Čistá logika bez three.js a DOM.
import { EDGE, ROAD_CLASSES, WAY, type RoadGraphData } from '../data/roadCodec.mjs';

/** příznaky hrany v `kind`: směry jízdy, běžný provoz (WAY.AI) a silnice, která se počítá do křižovatek */
export const CAR = { F: 1, B: 2, AI: 4, ROAD: 8 } as const;

export interface CarNet {
  kind: Uint8Array;
  /** hrany uzlu n: list[first[n]] až list[first[n + 1] − 1], každá hrana u obou konců */
  first: Int32Array;
  list: Int32Array;
}

export function carNet(d: RoadGraphData): CarNet {
  const { a: A, b: B, flags: F, way: W } = d.edges, cls = d.ways.cls, wf = d.ways.flags;
  const E = A.length, N = d.nodes.x.length, minor = ROAD_CLASSES.indexOf('service_minor');
  const { CAR_F, CAR_B } = EDGE, { AI } = WAY, { F: KF, B: KB, AI: KAI, ROAD: KR } = CAR;
  const kind = new Uint8Array(E), first = new Int32Array(N + 1);
  let total = 0;
  for (let e = 0; e < E; e++) {
    const f = F[e] & (CAR_F | CAR_B);
    if (f === 0) continue;
    const w = W[e];
    kind[e] = (f & CAR_F ? KF : 0) | (f & CAR_B ? KB : 0) | (wf[w] & AI ? KAI : 0) | (cls[w] !== minor ? KR : 0);
    first[A[e]]++; first[B[e]]++; total += 2;
  }
  let sum = 0;
  for (let n = 0; n <= N; n++) { const c = first[n]; first[n] = sum; sum += c; }
  const at = first.slice(), list = new Int32Array(total);
  for (let e = 0; e < E; e++) if (kind[e] !== 0) { list[at[A[e]]++] = e; list[at[B[e]]++] = e; }
  return { kind, first, list };
}
