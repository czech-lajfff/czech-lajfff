// Vozidla řízená misí (#189): mise zadá cíl, trasu po silničním grafu jede stejný řidič jako běžný provoz
// (odstup, pruhy, semafory, přechody a rezervace křižovatek v Traffic.ts). Čistá logika bez three.js a DOM.
import type { EdgePos, RoadGraph } from './RoadGraph';
import type { CarBody, EmergencyKind } from '../vehicles/carSpecs';
import type { AiCar } from './trafficStore';

/** siren = maják a siréna, ostatní uhýbají; beacons = jen maják, jede jako běžné auto; off = bez světel */
export type DriveLights = 'siren' | 'beacons' | 'off';
/**
 * driving = jede, waiting = stojí (červená, kolona), arrived = stojí u cíle nebo za překážkou těsně před ním,
 * unreachable = k cíli nevede cesta (vůz stojí na konci trasy), released = mise vůz pustila nebo odebrala
 */
export type DriveState = 'driving' | 'waiting' | 'arrived' | 'unreachable' | 'released';

export interface DriveTarget {
  x: number;
  z: number;
  /** směr, kterým má vůz u cíle stát (atan2(dx, dz)); v jednosměrce a tam, kudy se zajet nedá, platí směr příjezdu */
  heading?: number;
  /** lane = zastaví ve svém pruhu, kerb = u pravého okraje */
  stop?: 'lane' | 'kerb';
}

export interface DispatchOptions {
  owner: string;
  body: EmergencyKind | CarBody;
  from: { x: number; z: number };
  to: DriveTarget;
  lights?: DriveLights;
  /** násobek dovolené rychlosti (0,5–1,3); bez zadání 1,25 se sirénou, jinak 0,95 */
  speed?: number;
}

/** co mise o voze čte; stav stačí číst každý snímek */
export interface DrivenCar {
  readonly owner: string;
  readonly car: AiCar;
  readonly state: DriveState;
  /** zbývající vzdálenost po trase (m) */
  readonly left: number;
}

export interface PlanStep { edge: number; forward: boolean }

export interface DriveJob extends DrivenCar {
  state: DriveState;
  left: number;
  lights: DriveLights;
  target: DriveTarget;
  to: EdgePos;
  /** směr jízdy na cílové hraně */
  toForward: boolean;
  /** trasa od hrany, kde vznikla, po cílovou; rest[i] = vzdálenost od konce hrany i k cíli */
  plan: PlanStep[];
  rest: number[];
  /** po neúspěchu se trasa hledá znovu až v tomto čase */
  retryAt: number;
}

/** nejvýš vozidel řízených misemi najednou */
export const MAX_DRIVEN = 6;
/** nejdál od bodu zadání po silnici pro auta (m) */
export const DRIVE_SNAP = 60;
/** v této vzdálenosti před cílem platí stání za překážkou jako příjezd (m) a po jaké době (s) */
export const ARRIVE = { near: 25, wait: 3, at: 2.5 };

export interface DrivePlan { steps: PlanStep[]; rest: number[]; toForward: boolean }

/** poloha po směru jízdy na hraně od jejího začátku */
export const alongEdge = (len: number, s: number, forward: boolean): number => (forward ? s : len - s);

/**
 * Trasa vozu, který jede po hraně `edge` směrem `forward` a stojí `along` m od jejího začátku. Nejede přes `closed`
 * (kromě cílové hrany) a otočí se jen ve slepé ulici. usable = hrany, po kterých provoz jezdí. Null = cesta není.
 */
export function planDrive(g: RoadGraph, edge: number, forward: boolean, along: number, to: EdgePos, heading: number | undefined,
  closed: (edge: number) => boolean, usable: (edge: number) => boolean): DrivePlan | null {
  const E = g.d.edges, toLen = E.len[to.edge];
  const want = heading === undefined ? null : Math.cos(heading - g.pointAt(to.edge, to.s).h) >= 0;
  const dirs: (boolean | null)[] = want !== null && g.allowed(to.edge, want, 'car') ? [want, null] : [null];
  const start = { edge, forward };
  for (const dir of dirs) {
    // cíl je před autem na téže hraně
    if (edge === to.edge && (dir === null || dir === forward) && alongEdge(toLen, to.s, forward) >= along) {
      return { steps: [start], rest: [alongEdge(toLen, to.s, forward) - E.len[edge]], toForward: forward };
    }
    for (const filter of [(e: number) => (usable(e) && !closed(e)) || e === to.edge, (e: number) => !closed(e) || e === to.edge]) {
      const best = beyond(g, edge, forward, to, dir, filter);
      if (!best) continue;
      const steps: PlanStep[] = [start, ...best.steps];
      const toForward = steps[steps.length - 1].forward, rest = new Array<number>(steps.length);
      rest[steps.length - 1] = alongEdge(toLen, to.s, toForward) - toLen;
      for (let i = steps.length - 2; i >= 0; i--) rest[i] = rest[i + 1] + E.len[steps[i + 1].edge];
      return { steps, rest, toForward };
    }
  }
  return null;
}

/** Kolik uzlů před cílem se projde proti směru jízdy, než se pustí hledání po celém městě. */
const APPROACH_NODES = 250;
/**
 * K cíli se po hranách `use` nedá dojet: proti směru jízdy od něj cesty skončí dřív, než dosáhnou uzlu `node`. Bez toho by
 * hledání trasy kvůli cíli v ulici, kam běžný provoz nejezdí, prošlo celé město (až 300 ms na jedno vyslání).
 */
function cutOff(g: RoadGraph, node: number, goal: number, use: (e: number) => boolean): boolean {
  const E = g.d.edges, seen: number[] = [];
  const add = (n: number) => { if (!seen.includes(n)) seen.push(n); };
  if (!use(goal)) return true;
  if (g.allowed(goal, true, 'car')) add(E.a[goal]);
  if (g.allowed(goal, false, 'car')) add(E.b[goal]);
  for (let i = 0; i < seen.length; i++) {
    const n = seen[i];
    if (n === node || seen.length > APPROACH_NODES) return false;
    for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
      const e = g.adjEdge[k], into = E.b[e] === n;
      if (use(e) && g.allowed(e, into, 'car')) add(into ? E.a[e] : E.b[e]);
    }
  }
  return true;
}

/** nejrychlejší pokračování za koncem hrany; dir = požadovaný směr na cílové hraně (null = kterýkoli) */
function beyond(g: RoadGraph, edge: number, forward: boolean, to: EdgePos, dir: boolean | null, filter: (e: number) => boolean): { steps: PlanStep[]; time: number } | null {
  const E = g.d.edges, node = forward ? E.b[edge] : E.a[edge];
  let goal = to, use = filter, last: PlanStep | null = null, entry = -1;
  if (dir !== null) {
    // požadovaný směr: dojet k uzlu, od kterého cílová hrana začíná, a na ni až nakonec
    last = { edge: to.edge, forward: dir };
    entry = dir ? E.a[to.edge] : E.b[to.edge];
    if (entry === node && edge !== to.edge) return { steps: [last], time: 0 };
    let via = -1;
    for (let k = g.adjStart[entry]; k < g.adjStart[entry + 1]; k++) {
      const e = g.adjEdge[k];
      if (e === to.edge || !filter(e)) continue;
      const out = g.allowed(e, E.a[e] === entry, 'car');
      if (out || (via < 0 && g.allowed(e, E.b[e] === entry, 'car'))) via = e;
      if (out) break;
    }
    if (via < 0) return null;
    goal = at(g, via, E.a[via] === entry);
    use = (e) => e !== to.edge && filter(e);
  }
  if (cutOff(g, node, goal.edge, use)) return null;
  let best: { steps: PlanStep[]; time: number } | null = null;
  for (let pass = 0; pass < 2 && !best; pass++) {
    for (let k = g.adjStart[node]; k < g.adjStart[node + 1]; k++) {
      const e = g.adjEdge[k], fwd = E.a[e] === node;
      // otočka jen ve slepé ulici
      if ((e === edge) !== (pass === 1) || !g.allowed(e, fwd, 'car') || !use(e)) continue;
      const r = g.route(at(g, e, fwd), goal, 'car', undefined, use);
      if (!r || r.steps[0].forward !== fwd || (best && r.time >= best.time)) continue;
      const steps: PlanStep[] = r.steps.map((s) => ({ edge: s.edge, forward: s.forward }));
      if (last) {
        const end = steps[steps.length - 1];
        // poslední krok jen vyjel z uzlu, od kterého cílová hrana začíná
        if ((end.forward ? E.a[end.edge] : E.b[end.edge]) === entry) steps.pop();
        if (!steps.length) continue;
        steps.push(last);
      }
      best = { steps, time: r.time };
    }
  }
  return best;
}

/** bod těsně za začátkem hrany ve směru jízdy */
function at(g: RoadGraph, edge: number, forward: boolean): EdgePos {
  const len = g.d.edges.len[edge], s = forward ? Math.min(0.05, len / 2) : Math.max(len - 0.05, len / 2), p = g.pointAt(edge, s);
  return { edge, s, x: p.x, z: p.z, dist: 0 };
}
