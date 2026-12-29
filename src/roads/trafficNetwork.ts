// Průjezdná síť dopravní AI (#219). Provoz jezdí jen po části ulic (WAY.AI), takže některé jednosměrky v grafu končí
// ulicí, kam běžná auta nevjedou: první auto by na konci zůstalo stát a za ním celá ulice, v krátkém obousměrném kusu
// by se auta otáčela dokola. Do takových směrů nová auta nevjedou. Čistá logika bez three.js a DOM.
import type { RoadGraphData } from '../data/roadCodec.mjs';
import { CAR, carNet, type CarNet } from './carNet';

const { F: CAR_F, B: CAR_B, AI: CAR_AI } = CAR;

/** menší souvislá síť není město, ale zkušební graf: neomezuje se */
const MIN_NETWORK = 200;
/** nejvýš tolik výchozích směrů se vyzkouší, než se najde jeden z hlavní sítě */
const SEEDS = 64;

/**
 * Pro každý směr hrany (hrana × 2 + 1 po směru, hrana × 2 proti) 1, když se po ulicích provozu dá dojet do hlavní
 * souvislé sítě. Pohyb jako v Traffic.pickStep: na konci hrany kamkoli dál, otočka jen ve slepé ulici.
 */
export function liveLanes(d: RoadGraphData, net: CarNet = carNet(d)): Uint8Array {
  const A = d.edges.a, B = d.edges.b, E = A.length, S = 2 * E, { kind, first, list } = net;
  const runs = new Uint8Array(S);
  let total = 0;
  for (let e = 0; e < E; e++) {
    const k = kind[e];
    if ((k & CAR_AI) === 0) continue;
    if (k & CAR_F) { runs[2 * e + 1] = 1; total++; }
    if (k & CAR_B) { runs[2 * e] = 1; total++; }
  }

  const queue = new Int32Array(total);
  /** všechny směry, kam se dá z `seed` dojet (ahead), nebo odkud se dá dojet na něj; vrací jejich počet */
  const spread = (seed: number, ahead: boolean, seen: Uint8Array): number => {
    let head = 0, tail = 0;
    queue[tail++] = seed; seen[seed] = 1;
    while (head < tail) {
      const s = queue[head++];
      // uzel na konci směru, pozpátku na jeho začátku
      const n = ((s & 1) !== 0) === ahead ? B[s >> 1] : A[s >> 1];
      let onward = false;
      for (let k = first[n], end = first[n + 1]; k < end; k++) {
        const e = list[k];
        if (e === s >> 1) continue;
        const o = A[e] === n ? 2 * e + 1 : 2 * e; // směr z uzlu
        if (runs[o]) onward = true;
        const t = ahead ? o : o ^ 1;
        if (runs[t] && !seen[t]) { seen[t] = 1; queue[tail++] = t; }
      }
      // otočka na konci směru, ze kterého jiné pokračování není
      const back = s ^ 1;
      if (!onward && runs[back] && !seen[back]) { seen[back] = 1; queue[tail++] = back; }
    }
    return tail;
  };
  // hlavní síť: směr, ze kterého i na který vede cesta z většiny města (pasti mají dopředu jen pár hran)
  const seen = new Uint8Array(S);
  if (total >= MIN_NETWORK) for (let i = 0, s = 0; i < SEEDS; i++) {
    s = Math.floor((i + 0.5) / SEEDS * S);
    while (s < S && !runs[s]) s++;
    if (s >= S || spread(s, true, seen.fill(0)) < total / 2) continue;
    if (spread(s, false, seen.fill(0)) >= total / 2) return seen;
  }
  return seen.fill(1);
}

/** délka okruhu jednosměrek kolem jednoho bloku nebo ostrůvku (m); kratší je shluk uzlů jedné křižovatky */
const RING_MIN = 20, RING_MAX = 130;
/** místo na jedno auto na krátkém okruhu včetně křižovatek na něm (m) */
export const RING_SPACE = 12;

/**
 * Kolik aut smí na okruh vjet zvenčí. U okruhů od 50 m zůstává rezerva dvou míst jako dřív;
 * kratší okruh (např. 28 m u Národní) by při stejné rezervě nepustil nikoho, proto aspoň jedno auto.
 */
export function ringCapacity(len: number): number {
  return Math.max(1, Math.floor(len / RING_SPACE) - 2);
}

export interface TrafficRings {
  /** okruh, na kterém hrana leží (−1 = žádný) */
  of: Int16Array | Int32Array;
  /** délka okruhů (m) */
  len: Float32Array;
}

/**
 * Krátké okruhy jednosměrek (kruhový objezd, objíždění bloku, i malý blok pod 50 m). Když se okruh zaplní, každé auto
 * čeká na místo za nejbližší křižovatkou a nikdo nevyjede; dopravní AI proto na něj nepustí víc aut, než se vejde.
 */
export function trafficRings(d: RoadGraphData, net: CarNet = carNet(d)): TrafficRings {
  const A = d.edges.a, B = d.edges.b, L = d.edges.len, E = A.length, N = d.nodes.x.length, { kind, first, list } = net;
  // začátek a konec jednosměrky ve směru jízdy; −1 = není jednosměrka běžného provozu
  const start = new Int32Array(E).fill(-1), end = new Int32Array(E);
  for (let e = 0; e < E; e++) {
    const k = kind[e] & (CAR_F | CAR_B | CAR_AI);
    if (A[e] === B[e]) continue;
    if (k === (CAR_F | CAR_AI)) { start[e] = A[e]; end[e] = B[e]; } else if (k === (CAR_B | CAR_AI)) { start[e] = B[e]; end[e] = A[e]; }
  }
  const of = new Int32Array(E).fill(-1), len: number[] = [];
  const X = d.nodes.x, Z = d.nodes.z;
  // vzdálenost a předchozí hrana uzlu, platné jen se značkou aktuálního hledání
  const dist = new Float32Array(N), via = new Int32Array(N), mark = new Int32Array(N), open: number[] = [];
  for (let e0 = 0; e0 < E; e0++) {
    // zpátky je to vzdušnou čarou aspoň tolik, co měří hrana od začátku ke konci
    if (start[e0] < 0 || of[e0] >= 0 || L[e0] > RING_MAX) continue;
    // nejkratší návrat na začátek hrany; kam se vzdušnou čarou nevejde do okruhu, tam nehledat
    const goal = start[e0], stop = end[e0], gx = X[goal], gz = Z[goal], stamp = e0 + 1;
    if (L[e0] + Math.sqrt((X[stop] - gx) * (X[stop] - gx) + (Z[stop] - gz) * (Z[stop] - gz)) > RING_MAX) continue;
    open.length = 0;
    open.push(stop);
    dist[stop] = L[e0]; mark[stop] = stamp;
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[k]]) k = i;
      const n = open[k], at = dist[n];
      open[k] = open[open.length - 1]; open.pop();
      if (n === goal) break;
      for (let i = first[n]; i < first[n + 1]; i++) {
        const e = list[i];
        if (start[e] !== n) continue;
        const m = end[e], next = at + L[e], dx = X[m] - gx, dz = Z[m] - gz, left = RING_MAX - next;
        if (left < 0 || dx * dx + dz * dz > left * left) continue;
        const known = mark[m] === stamp;
        if (known && next >= dist[m]) continue;
        if (!known || !open.includes(m)) open.push(m);
        dist[m] = next; via[m] = e; mark[m] = stamp;
      }
    }
    if (mark[goal] !== stamp || dist[goal] < RING_MIN) continue;
    const id = len.length;
    len.push(dist[goal]);
    of[e0] = id;
    for (let n = goal; n !== stop;) { const e = via[n]; if (of[e] < 0) of[e] = id; n = start[e]; }
  }
  // −1 je vyhrazená pro hrany mimo okruh. Větší mapě ponecháme celý rozsah.
  return { of: len.length <= 32768 ? new Int16Array(of) : of, len: Float32Array.from(len) };
}
