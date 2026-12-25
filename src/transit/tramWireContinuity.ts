import type { Polyline } from '../core/util';
import { CONTACT_HEIGHT } from './tramWireHeight';

type Point = readonly [number, number, number];
type Wire = { a: Point; b: Point };
type Route = Pick<Polyline, 'sample' | 'length'>;
type Position = { x: number; y: number; z: number };
type Edge = {
  wire: Wire; start: Point; end: Point; dx: number; dz: number; length: number;
  next: Edge[];
};
type Pair = { forward: Edge; backward: Edge; token: symbol };
type Last = {
  track: Route; s: number; time: number; heading: number; x: number; z: number;
  wire: Wire; token: symbol; forward: boolean;
};

function edge(wire: Wire, start: Point, end: Point, next: Edge[]): Edge {
  const dx = end[0] - start[0], dz = end[2] - start[2];
  return { wire, start, end, dx, dz, length: Math.hypot(dx, dz), next };
}

// Společný musí být i výškový bod. Zaokrouhlení pouze kvůli dělení úseček.
const node = (p: Point) => p.map(v => Math.round(v * 1e5)).join(',');

// Jeden rozpočet pro celý align, ne pro jeden směr, výhybku nebo kořen.
// Započteme pár při hledání, přechod při jízdě, každou prohlédnutou
// návaznost (i odmítnutou) a každé vyhodnocení hrany ve výhledu.
export const WIRE_LIMITS = { inputs: 8192, wires: 1024, work: 2048 } as const;
type Work = { used: number; samples: number; hops: number; acquire: boolean; exhausted: boolean };
function take(work: Work) {
  if (work.used < WIRE_LIMITS.work) {
    work.used++;
    return true;
  }
  work.exhausted = true;
  return false;
}

const follows = (e: Edge, n: Edge) => e.dx * n.dx + e.dz * n.dz > 0;

// Dlouhý souběh: až za sto metry se ukáže, která kolej zatáčí.
// Hodnotíme celou dostupnou cestu v metrech podél vedení, ne počet úseček.
// Jen pro zahájení a výhybky, nikoli při běžné jízdě po jedné koleji.
const LOOK = 130, OFF_ROUTE = 6 ** 2;
function cost(first: Edge, track: Route, station: number, sign: number, work: Work) {
  const range = Math.min(LOOK, sign > 0 ? track.length - station : station);
  if (range <= 0) return 0;
  let best = Infinity;
  const stack = [{ e: first, distance: 0, sum: 0 }];
  while (stack.length) {
    if (!take(work)) return null;
    const { e, distance, sum } = stack.pop()!;
    const step = Math.min(range - distance, e.length);
    const t = step / e.length;
    work.samples++;
    const [x, z] = track.sample(station + sign * (distance + step));
    const error = (e.start[0] + e.dx * t - x) ** 2 + (e.start[2] + e.dz * t - z) ** 2;
    // Chybějící pokračování ani kolej odcházející z koridoru nesmí
    // vyhrát jen proto, že jsme ji srovnávali na kratším úseku.
    if (error > OFF_ROUTE) {
      best = Math.min(best, sum + OFF_ROUTE * (range - distance));
      continue;
    }
    const total = sum + step * error;
    if (total >= best) continue;
    const at = distance + step;
    const before = stack.length;
    // Vkládat odzadu: stejné pořadí DFS i při shodě skóre. Každé
    // vložení kromě kořene už stojí jednotku, i kdyby se větev neodebrala.
    if (at < range) for (let i = e.next.length - 1; i >= 0; i--) {
      if (!take(work)) return null;
      const n = e.next[i];
      if (follows(e, n)) stack.push({ e: n, distance: at, sum: total });
    }
    if (stack.length === before) best = Math.min(best, total + OFF_ROUTE * (range - at));
  }
  return best / range;
}

/** Pokusný výběr nad aktuálními kontaktními dráty, bez změny trasy a výšek. */
export class TramWireContinuity {
  private pairs = new Map<Wire, Pair>();
  private history = new WeakMap<object, Last>();

  // Diagnostika poslední přestavby a posledního výběru pro sondu.
  inputs = 0;
  readonly work: Work = { used: 0, samples: 0, hops: 0, acquire: false, exhausted: false };

  /** Po změně blízkého detailu. Nikdy nezveřejnit neúplnou ani starou síť. */
  rebuild(cells: Iterable<readonly Wire[]>): boolean {
    const pairs = new Map<Wire, Pair>();
    // Jeden seznam na uzel místo kvadratického součinu příjezdů a odjezdů.
    const starts = new Map<string, Edge[]>();
    const outgoing = (p: Point) => {
      const key = node(p);
      let list = starts.get(key);
      if (!list) starts.set(key, list = []);
      return list;
    };
    const reject = () => {
      this.pairs.clear();
      return false;
    };
    this.inputs = 0;
    for (const cell of cells) {
      if (this.inputs === WIRE_LIMITS.inputs) return reject();
      this.inputs++;
      for (const wire of cell) {
        if (this.inputs === WIRE_LIMITS.inputs) return reject();
        this.inputs++;
        if (pairs.has(wire)) continue;
        const { a, b } = wire;
        if (a[0] === b[0] && a[2] === b[2]) continue;
        if (pairs.size === WIRE_LIMITS.wires) return reject();
        const from = outgoing(a), to = outgoing(b);
        const forward = edge(wire, a, b, to), backward = edge(wire, b, a, from);
        if (!Number.isFinite(forward.length) || !Number.isFinite(a[1]) || !Number.isFinite(b[1])) return reject();
        pairs.set(wire, { forward, backward, token: this.pairs.get(wire)?.token ?? Symbol() });
        from.push(forward);
        to.push(backward);
      }
    }
    this.pairs = pairs;
    return true;
  }

  /** part = stabilní objekt jednoho článku. p před přitažením, s na ose článku,
   * time v sekundách. Při ztrátě kontaktu ponechá vstupní souřadnice. */
  align(part: object, track: Route, s: number, time: number, p: Position, heading: number): Wire | null {
    const work = this.work;
    work.used = work.samples = work.hops = 0;
    work.exhausted = false;
    const lost = () => {
      this.history.delete(part);
      return null;
    };
    const { x, y, z } = p;
    const sx = Math.sin(heading), sz = Math.cos(heading);
    const last = this.history.get(part);
    let current: Edge | undefined;
    if (last && last.track === track && time >= last.time && time - last.time <= 0.5
      && s >= last.s && s - last.s <= 3 && Math.hypot(x - last.x, z - last.z) <= 3
      && Math.cos(last.heading - heading) > 0.8) {
      const pair = this.pairs.get(last.wire);
      if (pair?.token === last.token) current = last.forward ? pair.forward : pair.backward;
    }

    // Řez kolmo na vůz má na společném konci jediný bod. Kolmé průměty
    // na dva různoběžné dráty by mohly naopak oba ležet uvnitř úseček.
    const parallel = (e: Edge) => e.dx * sx + e.dz * sz >= Math.sqrt(0.7) * e.length;
    const along = (a: Point) => (a[0] - x) * sx + (a[2] - z) * sz;
    work.acquire = !current;
    while (current && along(current.end) < 0) {
      if (!take(work)) return lost();
      work.hops++;
      const options: Edge[] = [];
      for (const n of current.next) {
        if (!take(work)) return lost();
        if (follows(current, n) && parallel(n)) options.push(n);
      }
      current = options[0];
      if (options.length > 1) {
        const station = s + along(current.start);
        let best = Infinity;
        for (const e of options) {
          const score = cost(e, track, station, 1, work);
          if (score === null) return lost();
          if (score < best) { best = score; current = e; }
        }
      }
    }

    let best = Infinity, chosen: Edge | undefined;
    let px = x, py = y, pz = z;
    const consider = (e: Edge) => {
      if (!parallel(e)) return;
      const dot = e.dx * sx + e.dz * sz;
      const t = -along(e.start) / dot;
      if (t < 0 || t > 1) return;
      const ax = e.start[0] + e.dx * t, az = e.start[2] + e.dz * t;
      const ay = e.start[1] + (e.end[1] - e.start[1]) * t - CONTACT_HEIGHT;
      const d2 = (ax - x) ** 2 + (az - z) ** 2;
      if (d2 >= 9 || Math.abs(ay - y) >= 1.5) return;
      let score = d2;
      if (work.acquire) {
        const pair = this.pairs.get(e.wire)!;
        const reverse = pair.forward === e ? pair.backward : pair.forward;
        const ahead = cost(e, track, s - t * e.length, 1, work);
        if (ahead === null) return;
        const behind = cost(reverse, track, s + (1 - t) * e.length, -1, work);
        if (behind === null) return;
        score += ahead + behind;
      }
      if (score < best) {
        best = score;
        chosen = e;
        px = ax; py = ay; pz = az;
      }
    };
    if (current) consider(current);
    if (work.acquire) for (const pair of this.pairs.values()) {
      if (!take(work)) return lost();
      consider(pair.forward);
      if (work.exhausted) return lost();
      consider(pair.backward);
      if (work.exhausted) return lost();
    }
    if (!chosen) return lost();
    p.x = px; p.y = py; p.z = pz;
    const pair = this.pairs.get(chosen.wire)!;
    this.history.set(part, { track, s, time, heading, x, z, wire: chosen.wire, token: pair.token, forward: chosen === pair.forward });
    return chosen.wire;
  }
}
