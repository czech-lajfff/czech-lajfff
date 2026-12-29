// Stopčáry uvnitř světelných křižovatek (#219). OSM kreslí semafor na každém křížení dvojité vozovky a často i na
// přechodu na výjezdu, takže hned za křižovatkou vzniká stopčára, před kterou se nevejde ani osobní auto. Skutečná
// křižovatka ji nemá: kdo vjel na zelenou, křižovatkou dojede. Auto, které by před ní čekalo, stojí v dráze příčného
// směru a zablokuje ho. Přechod na výjezdu si fázi drží podle nejbližší stopčáry řadiče (crossings.ts).
// Čistá logika bez three.js; sdílí ji worker světa (vodorovné značení) i příprava semaforů pro dopravu a jejich obraz.
import { EDGE, NODE, type RoadGraphData } from '../data/roadCodec.mjs';
import { CAR, carNet, type CarNet } from './carNet';

const { CAR_F, CAR_B, SIG_A, SIG_B } = EDGE, ROAD = CAR.ROAD;

/** vůz a mezera, které se mezi křižovatku a stopčáru musí vejít, aby tam mohl čekat (m) */
export const INNER_ROOM = 7;
/** nejvýš tolik m spojky mezi oběma křižovatkami (jako vzdálenost uzlů jednoho řadiče) */
const LINK_MAX = 45;
/** do této vzdálenosti za uzlem semaforu patří další křižovatka ke stejnému shluku (m) */
const AHEAD_MAX = 15;
/** do této vzdálenosti před křižovatkou se hledá stopčára ostatních vjezdů (m) */
const APPROACH_MAX = 60;

/** jízdní směr hrany: hrana × 2 + 1 po směru, hrana × 2 proti směru (jako Traffic.laneKey) */
export const laneKeyOf = (edge: number, forward: boolean): number => edge * 2 + (forward ? 1 : 0);

/**
 * posun (s) stopčáry před uzlem: u křižovatky za poloměr nejširší silnice, u semaforového přechodu před zebrou
 * (zóna přechodu 2 m a 1 m rezerva), jinak přímo v uzlu
 */
export function stopOffset(carDegree: number, nodeWidth: number, crossing = false): number {
  return carDegree >= 3 ? nodeWidth / 2 + 1.5 : crossing ? 3 : 0.5;
}

/** Stejná poloha stopčáry při kreslení i při výpočtu místa pro čekající vůz. */
export function signalOffsetOnEdge(d: RoadGraphData, node: number, len: number, degree: number, width: number): number {
  return Math.min(len * 0.8, stopOffset(degree, width, (d.nodes.flags[node] & NODE.CROSSING) !== 0));
}

/** směry hran uvnitř světelných křižovatek: stopčára na nich neplatí a auta na nich mají stejnou fázi jako na vjezdu */
export function innerLanes(d: RoadGraphData, carDegree: ArrayLike<number>, nodeWidth: ArrayLike<number>, net: CarNet = carNet(d)): Set<number> {
  const { a: A, b: B, flags: F, len: L } = d.edges, { kind, first, list } = net;
  const car = (e: number) => (kind[e] & ROAD) !== 0;
  const roadsAt = (n: number): number[] => {
    const out: number[] = [];
    for (let k = first[n]; k < first[n + 1]; k++) if (car(list[k])) out.push(list[k]);
    return out;
  };
  const start = (e: number, f: boolean) => (f ? A[e] : B[e]);
  const end = (e: number, f: boolean) => (f ? B[e] : A[e]);
  const drives = (e: number, f: boolean) => (F[e] & (f ? CAR_F : CAR_B)) !== 0;
  const signal = (e: number, f: boolean) => (F[e] & (f ? SIG_B : SIG_A)) !== 0;
  /** druhá hrana průběžného uzlu, po které se dá jet stejným směrem (dir −1 = do uzlu, 1 = z uzlu) */
  const through = (node: number, e: number, dir: -1 | 1): { e: number; f: boolean } | null => {
    for (const o of roadsAt(node)) {
      if (o === e) continue;
      const f = dir > 0 ? A[o] === node : B[o] === node;
      return drives(o, f) ? { e: o, f } : null;
    }
    return null;
  };
  /** má vjezd do křižovatky semafor, nebo vede z jiné křižovatky téhož shluku? */
  const controlled = (e: number, f: boolean): boolean => {
    let dist = 0;
    const seen = new Set<number>();
    for (;;) {
      const k = laneKeyOf(e, f);
      if (seen.has(k)) return false;
      seen.add(k);
      if (signal(e, f)) return true;
      dist += L[e];
      const n = start(e, f);
      if (carDegree[n] >= 3) return dist < LINK_MAX;
      if (dist > APPROACH_MAX) return false;
      const p = through(n, e, -1);
      if (!p) return false;
      e = p.e; f = p.f;
    }
  };
  const out = new Set<number>();
  const path: number[] = [];
  const seen = new Set<number>();
  for (let e0 = 0; e0 < A.length; e0++) {
    if (!(F[e0] & (SIG_A | SIG_B)) || !car(e0)) continue;
    for (let k = 0; k < 2; k++) {
      const f0 = k === 0;
      if (!signal(e0, f0) || !drives(e0, f0)) continue;
      path.length = 0;
      path.push(laneKeyOf(e0, f0));
      const n0 = end(e0, f0);
      // spojka k další křižovatce shluku (přechod na výjezdu ji nemá)
      let e = e0, f = f0, n = n0, dist = 0;
      seen.clear();
      seen.add(laneKeyOf(e, f));
      while (carDegree[n] === 2 && dist <= AHEAD_MAX) {
        const p = through(n, e, 1);
        if (!p) break;
        const pk = laneKeyOf(p.e, p.f);
        if (seen.has(pk)) break;
        seen.add(pk);
        e = p.e; f = p.f; dist += L[e]; n = end(e, f);
        path.push(pk);
      }
      if (carDegree[n] < 3 || dist > AHEAD_MAX) path.length = 1;
      // Na krátkém obousměrném výjezdu potvrzuje protější stopčára, že přechod navazuje
      // na řízený vjezd. Bez této vazby zachováme samostatný přechod i jeho stopčáru.
      const paired = carDegree[n0] === 2 && (d.nodes.flags[n0] & NODE.CROSSING) !== 0 &&
        drives(e0, !f0) && signal(e0, !f0) && carDegree[start(e0, f0)] >= 3;
      const offset = paired ? signalOffsetOnEdge(d, n0, L[e0], carDegree[n0], nodeWidth[n0])
        : carDegree[n0] >= 3 ? stopOffset(carDegree[n0], nodeWidth[n0]) : 0;
      // křižovatka před stopčárou
      e = e0; f = f0; dist = L[e];
      seen.clear();
      seen.add(laneKeyOf(e, f));
      while (carDegree[start(e, f)] === 2 && dist < LINK_MAX) {
        const p = through(start(e, f), e, -1);
        if (!p || signal(p.e, p.f)) break;
        const pk = laneKeyOf(p.e, p.f);
        if (seen.has(pk)) break;
        seen.add(pk);
        e = p.e; f = p.f; dist += L[e];
        path.push(pk);
      }
      const from = start(e, f);
      if (carDegree[from] < 3 || from === n0) continue;
      if (dist - offset - Math.max(3, nodeWidth[from] / 2) - 1 >= INNER_ROOM) continue;
      // jen když křižovatku před stopčárou řídí semafory na všech ostatních vjezdech
      let entries = 0, all = true;
      for (const o of roadsAt(from)) {
        if (o === e) continue;
        const into = B[o] === from;
        if (!drives(o, into)) continue;
        entries++;
        if (!controlled(o, into)) { all = false; break; }
      }
      if (all && entries) for (const key of path) out.add(key);
    }
  }
  return out;
}

/** křižovatky, do kterých se vjíždí od stopčáry (i přes krátkou spojku s průběžnými uzly) */
export function signalJunctions(g: { d: RoadGraphData; adjStart: ArrayLike<number>; adjEdge: ArrayLike<number> },
  carDegree: ArrayLike<number>, stops: readonly { edge: number; node: number }[]): Set<number> {
  const { a: A, b: B, flags: F, len: L } = g.d.edges;
  const out = new Set<number>();
  for (const st of stops) {
    let e = st.edge, n = st.node, dist = 0;
    const seen = new Set<number>([e]);
    while (carDegree[n] === 2 && dist < LINK_MAX) {
      let next = -1;
      for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
        const o = g.adjEdge[k];
        if (o !== e && F[o] & (A[o] === n ? CAR_F : CAR_B)) { next = o; break; }
      }
      if (next < 0 || seen.has(next)) break;
      seen.add(next);
      e = next; dist += L[e]; n = A[e] === n ? B[e] : A[e];
    }
    if (carDegree[n] >= 3) out.add(n);
  }
  return out;
}
