// Trasy nočních závodů ze silničního grafu (#1144): sprint mezi dvěma body, okruh kolem bloku a rozjezd od semaforu.
// Vede jen po ulicích pro auta ve směru provozu, bez pěších zón, bez tramvají v dlažbě a bez tunelů. Čistá logika.
import { EDGE, NODE, SURFACES, WAY } from '../data/roadCodec.mjs';
import { angleDiff, mulberry32 } from '../core/util';
import type { EdgePos, RoadGraph, RouteStep } from '../roads/RoadGraph';

export type RaceKind = 'sprint' | 'circuit' | 'drag';
export const RACE_KINDS: readonly RaceKind[] = ['sprint', 'circuit', 'drag'];

export interface Checkpoint {
  x: number;
  z: number;
  /** vzdálenost od startu po trase (u okruhu v prvním kole) */
  s: number;
  radius: number;
}

export interface RaceRoute {
  kind: RaceKind;
  /** stálé označení trasy pro rekordy (první a poslední OSM cesta a délka) */
  id: string;
  steps: RouteStep[];
  /** osa silnice [x, z, …]; u okruhu poslední bod = první */
  points: number[];
  /** délka jednoho kola (m) a počet kol */
  length: number;
  laps: number;
  /** poslední bod je cíl (u okruhu start) */
  checkpoints: Checkpoint[];
  from?: string;
  to?: string;
  stats: RouteStats;
}

export interface RouteStats {
  /** podíl délky s aspoň dvěma pruhy v jednom směru */
  wide: number;
  junctionsPerKm: number;
  signalsPerKm: number;
  /** podíl délky s tramvajovým pásem v asfaltu */
  tram: number;
  /** nejostřejší zatáčka mezi hranami (rad) */
  sharpest: number;
}

const RACE_CLASSES = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
  'tertiary', 'tertiary_link']);
const ASPHALT = SURFACES.indexOf('asphalt'), CONCRETE = SURFACES.indexOf('concrete');

export const ROUTE_LIMITS = {
  sprint: { min: 1500, max: 4500 },
  circuit: { min: 1200, max: 4000 },
  drag: { min: 400, max: 400 },
  /** ostřejší zlom mezi hranami je otočka, tu závod neobsahuje (rad) */
  turn: 2.2,
  /** největší odchylka směru na rozjezdu (rad) */
  straight: 0.18,
  /** nejdál start od srazu (m) */
  reach: 1500,
  dragReach: 3000,
} as const;

/** ulice, po které se smí závodit (směr hlídá RoadGraph.allowed) */
export function raceable(g: RoadGraph, e: number): boolean {
  const { edges, ways } = g.d, w = edges.way[e];
  if (!(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) || !(ways.flags[w] & WAY.AI)) return false;
  if (g.d.tunnels?.has(e) || !RACE_CLASSES.has(g.className(e))) return false;
  // dlažba (a tím i tramvajové tratě v kostkách) a nezpevněné cesty vypadávají
  return ways.surf[w] === ASPHALT || ways.surf[w] === CONCRETE;
}

/** pruhy v jednom směru jízdy */
export function lanesOneWay(g: RoadGraph, e: number): number {
  const w = g.wayOf(e);
  return Math.max(1, Math.floor(g.d.ways.lanes[w] / (oneWay(g, e) ? 1 : 2)));
}

export const oneWay = (g: RoadGraph, e: number): boolean =>
  (g.d.edges.flags[e] & EDGE.CAR_F) === 0 || (g.d.edges.flags[e] & EDGE.CAR_B) === 0;

const endNode = (g: RoadGraph, st: { edge: number; forward: boolean }): number =>
  st.forward ? g.d.edges.b[st.edge] : g.d.edges.a[st.edge];

/** směr jízdy na začátku a na konci hrany */
function headings(g: RoadGraph, e: number, forward: boolean): [number, number] {
  const len = g.d.edges.len[e];
  const a = g.pointAt(e, 0).h, b = g.pointAt(e, len).h;
  return forward ? [a, b] : [b + Math.PI, a + Math.PI];
}

function turnBetween(g: RoadGraph, p: RouteStep, q: RouteStep): number {
  if (p.edge === q.edge) return p.forward === q.forward ? 0 : Math.PI;
  return Math.abs(angleDiff(headings(g, p.edge, p.forward)[1], headings(g, q.edge, q.forward)[0]));
}

const atEdge = (g: RoadGraph, edge: number, s: number): EdgePos => {
  const p = g.pointAt(edge, s);
  return { edge, s, x: p.x, z: p.z, dist: 0 };
};

export function routeStats(g: RoadGraph, steps: readonly RouteStep[]): RouteStats {
  let total = 0, wide = 0, tram = 0, junctions = 0, signals = 0, sharpest = 0;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i], l = Math.abs(st.s1 - st.s0);
    total += l;
    if (lanesOneWay(g, st.edge) >= 2) wide += l;
    if (g.d.ways.flags[g.wayOf(st.edge)] & WAY.TRAM) tram += l;
    if (i + 1 === steps.length) break;
    const n = endNode(g, st);
    if (g.carDegree[n] >= 3) junctions++;
    if (signalAt(g, st)) signals++;
    sharpest = Math.max(sharpest, turnBetween(g, st, steps[i + 1]));
  }
  const km = Math.max(0.001, total / 1000);
  return { wide: total ? wide / total : 0, tram: total ? tram / total : 0, junctionsPerKm: junctions / km, signalsPerKm: signals / km, sharpest };
}

/** semafor na konci projetého kroku */
function signalAt(g: RoadGraph, st: { edge: number; forward: boolean }): boolean {
  return (g.d.edges.flags[st.edge] & (st.forward ? EDGE.SIG_B : EDGE.SIG_A)) !== 0 || (g.d.nodes.flags[endNode(g, st)] & NODE.SIGNAL) !== 0;
}

/** nižší = lepší trasa: široké třídy, málo křižovatek a semaforů */
export const routeCost = (s: RouteStats): number =>
  (1 - s.wide) * 2 + s.junctionsPerKm * 0.06 + s.signalsPerKm * 0.12 + s.tram + Math.max(0, s.sharpest - 1.8);

/** Kontrola celé trasy: návaznost, směr provozu, povolené ulice, bez otoček. Vrací důvod, nebo null. */
export function routeProblem(g: RoadGraph, route: Pick<RaceRoute, 'steps' | 'kind'>): string | null {
  const { steps } = route;
  if (!steps.length) return 'prázdná trasa';
  const n = steps.length, used = new Set<number>();
  for (let i = 0; i < n; i++) {
    const st = steps[i];
    if (!raceable(g, st.edge)) return `hrana ${st.edge} není pro závod`;
    if (!g.allowed(st.edge, st.forward, 'car')) return `hrana ${st.edge} v protisměru`;
    if ((st.s1 > st.s0) !== st.forward) return `hrana ${st.edge} má obrácený směr`;
    const closing = route.kind === 'circuit' && i === n - 1;
    if (used.has(st.edge) && !closing) return `hrana ${st.edge} se opakuje`;
    used.add(st.edge);
    if (i + 1 === n) break;
    const q = steps[i + 1], start = q.forward ? g.d.edges.a[q.edge] : g.d.edges.b[q.edge];
    if (endNode(g, st) !== start) return `za hranou ${st.edge} trasa nenavazuje`;
    if (turnBetween(g, st, q) > ROUTE_LIMITS.turn) return `za hranou ${st.edge} je otočka`;
  }
  if (route.kind === 'circuit') {
    const a = steps[0], z = steps[n - 1];
    if (n < 3 || a.edge !== z.edge || a.forward !== z.forward || Math.abs(a.s0 - z.s1) > 0.5) return 'okruh se neuzavírá';
  }
  return null;
}

const MAX_GAP = 350;

/** Kontrolní body: za každou výraznou zatáčkou a nejdál po 350 m, poslední v cíli. */
export function checkpointsFor(g: RoadGraph, steps: readonly RouteStep[], length: number): Checkpoint[] {
  const out: Checkpoint[] = [];
  const put = (st: RouteStep, along: number, s: number) => {
    const p = g.pointAt(st.edge, st.forward ? st.s0 + along : st.s0 - along);
    out.push({ x: p.x, z: p.z, s, radius: g.d.ways.w[g.wayOf(st.edge)] / 2 + 7 });
  };
  let s = 0, last = 0;
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i], l = Math.abs(st.s1 - st.s0), turned = i > 0 && turnBetween(g, steps[i - 1], st) > 0.6;
    // bod za zatáčkou leží až za křižovatkou, aby ho nešlo projet rovně
    const after = Math.min(l, 25);
    if (turned && s + after - last > 40 && length - s - after > 60) { put(st, after, s + after); last = s + after; }
    while (s + l - last > MAX_GAP && length - last - MAX_GAP > 60) { last += MAX_GAP; put(st, last - s, last); }
    s += l;
  }
  const end = steps[steps.length - 1];
  put(end, Math.abs(end.s1 - end.s0), length);
  return out;
}

function finish(g: RoadGraph, kind: RaceKind, steps: RouteStep[], laps = 1): RaceRoute | null {
  const clean = steps.filter((st) => Math.abs(st.s1 - st.s0) > 0.01);
  if (routeProblem(g, { kind, steps: clean })) return null;
  const { points, length } = g.buildRoute('car', clean, 0);
  const first = g.d.ways.id[g.wayOf(clean[0].edge)], end = clean[clean.length - 1], last = g.d.ways.id[g.wayOf(end.edge)];
  return {
    kind, id: `${kind}:${first}:${last}:${Math.round(length)}`, steps: clean, points, length, laps,
    checkpoints: checkpointsFor(g, clean, length), from: g.nameOf(clean[0].edge), to: g.nameOf(end.edge), stats: routeStats(g, clean),
  };
}

/** začátky závodu poblíž srazu: rovný kus víceproudé ulice, nejbližší napřed */
function starts(g: RoadGraph, x: number, z: number, reach: number = ROUTE_LIMITS.reach): { edge: number; forward: boolean; d: number }[] {
  const out: { edge: number; forward: boolean; d: number }[] = [];
  for (const e of g.edgesNear(x, z, reach, (k) => raceable(g, k) && g.d.edges.len[k] >= 40)) {
    const p = g.pointAt(e, g.d.edges.len[e] / 2), d = Math.hypot(p.x - x, p.z - z);
    if (d > reach) continue;
    for (const forward of [true, false]) if (g.allowed(e, forward, 'car')) out.push({ edge: e, forward, d: d + (lanesOneWay(g, e) >= 2 ? 0 : 400) });
  }
  return out.sort((a, b) => a.d - b.d || a.edge - b.edge || Number(b.forward) - Number(a.forward));
}

/** trasa, která z výchozí hrany skutečně odjede daným směrem */
function leg(g: RoadGraph, from: EdgePos, forward: boolean, to: EdgePos, use: (e: number) => boolean): { steps: RouteStep[]; time: number } | null {
  const r = g.route(from, to, 'car', 30000, use);
  return r && r.steps[0].forward === forward ? r : null;
}

export interface RouteRequest {
  kind: RaceKind;
  /** místo srazu */
  x: number;
  z: number;
  seed: number;
}

/** Vybere trasu poblíž srazu; stejné semínko dá stejnou trasu. Null = okolí nic vhodného nenabízí. */
export function generateRoute(g: RoadGraph, o: RouteRequest): RaceRoute | null {
  const search = searchRoute(g, o);
  for (;;) { const r = search.next(); if (r.done) return r.value; }
}

/** Totéž po částech: každý krok je nejvýš jeden pokus (jednotky ms), ať hledání nezasekne snímek. */
export function* searchRoute(g: RoadGraph, o: RouteRequest): Generator<void, RaceRoute | null> {
  const rnd = mulberry32(o.seed);
  if (o.kind === 'drag') return dragRoute(g, o, rnd);
  const from = starts(g, o.x, o.z);
  if (!from.length) return null;
  const { min, max } = ROUTE_LIMITS[o.kind];
  const far = o.kind === 'sprint' ? max : max / 2;
  const found: RaceRoute[] = [];
  const near = from.slice(0, 24);
  for (let i = 0; i < 260 && found.length < 6 && (i < 60 || !found.length); i++) {
    yield;
    // když široké třídy nestačí, smí být obrátka i na užší ulici
    const lanes = i < 60 ? 2 : 1;
    const a = near[Math.floor(rnd() * near.length)];
    const len = g.d.edges.len[a.edge], start = atEdge(g, a.edge, a.forward ? 8 : len - 8);
    const pick = (): EdgePos | null => {
      const ang = rnd() * 2 * Math.PI, r = min * 0.4 + rnd() * (far * 0.75 - min * 0.4);
      const p = g.nearest(start.x + Math.cos(ang) * r, start.z + Math.sin(ang) * r, 'car', 250,
        (e) => raceable(g, e) && lanesOneWay(g, e) >= lanes && g.d.edges.len[e] >= 25);
      return p && atEdge(g, p.edge, g.d.edges.len[p.edge] / 2);
    };
    const mid = pick();
    if (!mid || mid.edge === a.edge) continue;
    const use = (e: number) => raceable(g, e);
    const out = leg(g, start, a.forward, mid, use);
    if (!out) continue;
    let steps = out.steps;
    if (o.kind === 'circuit') {
      // zpátky jinudy: hrany první poloviny jsou zakázané, uzavře se stejnou hranou a směrem jako start
      const used = new Set(steps.map((s) => s.edge)), last = steps[steps.length - 1];
      used.delete(mid.edge); used.delete(a.edge);
      const back = leg(g, mid, last.forward, start, (e) => raceable(g, e) && !used.has(e));
      if (!back || back.steps[back.steps.length - 1].forward !== a.forward) continue;
      const [join, ...rest] = back.steps;
      steps = [...steps.slice(0, -1), { ...last, s1: join.s1 }, ...rest];
    }
    const length = steps.reduce((s, st) => s + Math.abs(st.s1 - st.s0), 0);
    if (length < min || length > max) continue;
    const route = finish(g, o.kind, steps, o.kind === 'circuit' ? (length < 2000 ? 3 : 2) : 1);
    if (route && !found.some((f) => f.id === route.id)) found.push(route);
  }
  return found.sort((a, b) => routeCost(a.stats) - routeCost(b.stats))[0] ?? null;
}

/** Rozjezd: 400 m rovně od semaforu po víceproudé ulici, další semafor až za cílem. */
function dragRoute(g: RoadGraph, o: RouteRequest, rnd: () => number): RaceRoute | null {
  const found: { steps: RouteStep[]; d: number }[] = [];
  for (const st of starts(g, o.x, o.z, ROUTE_LIMITS.dragReach)) {
    const E = g.d.edges, node = st.forward ? E.a[st.edge] : E.b[st.edge];
    if (lanesOneWay(g, st.edge) < 2 || !signalNode(g, node)) continue;
    const steps = straightFrom(g, st.edge, st.forward, ROUTE_LIMITS.drag.min);
    if (steps) found.push({ steps, d: st.d });
  }
  if (!found.length) return null;
  const top = found.sort((a, b) => a.d - b.d).slice(0, 5);
  return finish(g, 'drag', top[Math.floor(rnd() * top.length)].steps);
}

function signalNode(g: RoadGraph, n: number): boolean {
  if (g.d.nodes.flags[n] & NODE.SIGNAL) return true;
  for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
    const e = g.adjEdge[k];
    if (g.d.edges.flags[e] & (g.d.edges.b[e] === n ? EDGE.SIG_B : EDGE.SIG_A)) return true;
  }
  return false;
}

/** kroky rovně za hranou v součtu `want` m, nebo null, když ulice zatočí, zúží se nebo přijde semafor */
export function straightFrom(g: RoadGraph, edge: number, forward: boolean, want: number): RouteStep[] | null {
  const E = g.d.edges, dir = headings(g, edge, forward)[0], steps: RouteStep[] = [], seen = new Set<number>();
  let e = edge, f = forward, left = want;
  for (;;) {
    if (seen.has(e) || !raceable(g, e) || lanesOneWay(g, e) < 2) return null;
    seen.add(e);
    let bent = false;
    g.forEachSeg(e, (ax, az, bx, bz) => {
      if (Math.hypot(bx - ax, bz - az) < 3) return;
      const h = Math.atan2(bx - ax, bz - az) + (f ? 0 : Math.PI);
      if (Math.abs(angleDiff(dir, h)) > ROUTE_LIMITS.straight) bent = true;
    });
    if (bent) return null;
    const len = E.len[e], use = Math.min(left, len);
    steps.push({ edge: e, forward: f, s0: f ? 0 : len, s1: f ? use : len - use });
    left -= use;
    if (left <= 0.01) return steps;
    const n = f ? E.b[e] : E.a[e];
    if (signalNode(g, n)) return null;
    let best = -1, bestTurn: number = ROUTE_LIMITS.straight;
    for (let k = g.adjStart[n]; k < g.adjStart[n + 1]; k++) {
      const q = g.adjEdge[k], qf = E.a[q] === n;
      if (q === e || !g.allowed(q, qf, 'car')) continue;
      const turn = Math.abs(angleDiff(dir, headings(g, q, qf)[0]));
      if (turn < bestTurn) { bestTurn = turn; best = q; }
    }
    if (best < 0) return null;
    f = E.a[best] === n;
    e = best;
  }
}
