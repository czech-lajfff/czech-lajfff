import { EDGE, ROAD_CLASSES, WAY, type RoadGraphData } from '../data/roadCodec.mjs';
import { toLocal } from '../geo/proj';
import { gateCrossing, type SportGate, type SportPosition, type SportRoute } from '../missions/sportRun';
import { RoadGraph, type EdgePos, type RouteStep } from '../roads/RoadGraph';
import { offsetRuns } from '../city/pedLogic';
import type { TKey } from '../i18n';

/** Versioned, variable-length course format: ordered map anchors + distance-based splits (42.195 km fits unchanged). */
export interface RunningRouteDefinition {
  readonly id: string;
  readonly title: TKey;
  /** WGS84 start; the last point in anchors must return here for a closed course. */
  readonly start: readonly [number, number];
  /** Ordered public footpath anchors, including the finish at the start. */
  readonly anchors: readonly (readonly [number, number])[];
  /** Approximate public-route reference used to sanity-check the independently routed game length. */
  readonly expectedMeters: number;
  readonly bridgeWalks?: Readonly<Record<string, 'north' | 'south'>>;
}

export interface RunningCourse {
  readonly id: string;
  readonly title: TKey;
  readonly path: readonly number[];
  readonly cumulative: readonly number[];
  readonly distanceMeters: number;
  readonly start: { readonly x: number; readonly z: number };
  /** Walking height along the course; passes under bridges the loop runs beneath. */
  readonly heightAt: (distance: number) => number;
  readonly sportRoute: SportRoute;
  readonly bridgeSpans: readonly { readonly name: string; readonly from: number; readonly to: number }[];
}

/** These anchors describe distinct public loops; the displayed line is rebuilt from the released OSM foot graph. */
export const RUNNING_ROUTES: readonly RunningRouteDefinition[] = [
  {
    id: 'stromovka', title: 'running.route.stromovka', start: [50.1041, 14.4240], expectedMeters: 3100,
    anchors: [[50.1085, 14.4245], [50.1070, 14.4180], [50.1040, 14.4140], [50.1032, 14.4185], [50.1041, 14.4240]],
  },
  {
    id: 'letna', title: 'running.route.letna', start: [50.0966, 14.4248], expectedMeters: 2600,
    anchors: [[50.0978, 14.4200], [50.0968, 14.4160], [50.0950, 14.4118], [50.0950, 14.4162], [50.0957, 14.4215], [50.0966, 14.4248]],
  },
  {
    id: 'naplavka', title: 'running.route.naplavka', start: [50.07392, 14.41407], expectedMeters: 2850,
    bridgeWalks: { 'Jiráskův most': 'north', 'most Legií': 'north' },
    anchors: [
      [50.07419, 14.41484], [50.07593, 14.41411],
      [50.07584, 14.41314], [50.07568, 14.41129], [50.07553, 14.40893],
      [50.07837, 14.40813], [50.08132, 14.40807], [50.08138, 14.41005],
      [50.08147, 14.41285], [50.07855, 14.41410], [50.07766, 14.41467],
      [50.07537, 14.41469], [50.07419, 14.41484], [50.07392, 14.41407],
    ],
  },
  {
    id: 'petrin', title: 'running.route.petrin', start: [50.0808, 14.4050], expectedMeters: 3000,
    anchors: [[50.0830, 14.4000], [50.0850, 14.3960], [50.0833, 14.3950], [50.0810, 14.3990], [50.0808, 14.4050]],
  },
];

const RUNNABLE_CLASSES = new Set(['footway', 'pedestrian', 'path', 'steps', 'cycleway', 'square', 'crossing', 'bridleway', 'track']);
// These bridge sidewalks are separate, unnamed OSM ways in the distributed graph.
const RIVERSIDE_BRIDGE_NAMES: Readonly<Record<number, string>> = {
  397818112: 'Palackého most',
  397819197: 'Palackého most',
  250682927: 'most Legií',
  250682929: 'most Legií',
  133330974: 'Jiráskův most',
  1159493902: 'Jiráskův most',
};
const RIVERSIDE_BRIDGES = new Set(Object.values(RIVERSIDE_BRIDGE_NAMES));
const bridgeName = (g: RoadGraph, edge: number) => g.nameOf(edge) ?? RIVERSIDE_BRIDGE_NAMES[g.d.ways.id[g.wayOf(edge)]] ?? '';
const MAX_SNAP_METERS = 45;
const GATE_SPACING_METERS = 18;
const GATE_HALF_WIDTH_METERS = 3.2;
const SPLIT_METERS = 1000;
const MIN_SOURCE_RATIO = 0.65;
const MAX_SOURCE_RATIO = 1.35;
const courseGraphCache = new WeakMap<RoadGraph, RoadGraph>();

function bridgeSidewalk(graph: RoadGraph, edge: number): number {
  const { d } = graph, way = d.edges.way[edge];
  if (!(d.edges.flags[edge] & EDGE.BRIDGE) || RUNNABLE_CLASSES.has(ROAD_CLASSES[d.ways.cls[way]])) return 0;
  return d.ways.flags[way] & (WAY.SIDEWALK_R | WAY.SIDEWALK_L);
}

export function isRunningEdge(graph: RoadGraph, edge: number): boolean {
  const { d } = graph;
  if (!(d.edges.flags[edge] & EDGE.FOOT)) return false;
  const way = d.edges.way[edge];
  return RUNNABLE_CLASSES.has(ROAD_CLASSES[d.ways.cls[way]]) || bridgeSidewalk(graph, edge) !== 0;
}

/** Use a component index built from runnable footways and marked bridge sidewalks. */
function runningGraphFor(graph: RoadGraph): RoadGraph {
  const cached = courseGraphCache.get(graph);
  if (cached) return cached;
  const flags = graph.d.edges.flags.slice();
  for (let edge = 0; edge < flags.length; edge++) if (!isRunningEdge(graph, edge)) flags[edge] &= ~EDGE.FOOT;
  const data: RoadGraphData = { ...graph.d, edges: { ...graph.d.edges, flags } };
  const filtered = new RoadGraph(data);
  courseGraphCache.set(graph, filtered);
  return filtered;
}

function appendPoint(out: number[], x: number, z: number): void {
  const n = out.length;
  if (n >= 2 && Math.hypot(out[n - 2] - x, out[n - 1] - z) < 0.05) return;
  out.push(x, z);
}

function bridgeWalkPoints(graph: RoadGraph, step: RouteStep, preference: 'north' | 'south'): number[] {
  const { edge, forward } = step;
  const centerline = graph.buildRoute('foot', [step], 0).points;
  const flags = bridgeSidewalk(graph, edge);
  if (!flags) return centerline;
  const dx = (centerline[centerline.length - 2] - centerline[0]) * (forward ? 1 : -1);
  const wantsRight = preference === 'north' ? dx < 0 : dx > 0;
  const preferredFlag = wantsRight ? WAY.SIDEWALK_R : WAY.SIDEWALK_L;
  const selectedFlag = flags & preferredFlag ? preferredFlag : flags;
  const rightOnWay = selectedFlag === WAY.SIDEWALK_R;
  const side = rightOnWay === forward ? 1 : -1;
  const offset = graph.d.ways.w[graph.d.edges.way[edge]] / 2 + 0.8;
  return offsetRuns(centerline, side, 4, () => offset, 0)[0] ?? centerline;
}

function cumulativeLength(points: readonly number[]): number[] {
  const cum = [0];
  for (let i = 2; i < points.length; i += 2)
    cum.push(cum[cum.length - 1] + Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]));
  return cum;
}

export function pointOnRunningPath(path: readonly number[], cumulative: readonly number[], distance: number): {
  x: number; z: number; tx: number; tz: number;
} {
  const end = cumulative[cumulative.length - 1], target = Math.max(0, Math.min(end, distance));
  const point = (s: number): { x: number; z: number; tx: number; tz: number } => {
    let lo = 0, hi = cumulative.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cumulative[mid] <= s) lo = mid; else hi = mid; }
    const ax = path[lo * 2], az = path[lo * 2 + 1], bx = path[hi * 2], bz = path[hi * 2 + 1];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    const f = Math.max(0, Math.min(1, (s - cumulative[lo]) / length));
    return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, tx: (bx - ax) / length, tz: (bz - az) / length };
  };
  const center = point(target), before = point(Math.max(0, target - 4)), after = point(Math.min(end, target + 4));
  const dx = after.x - before.x, dz = after.z - before.z, length = Math.hypot(dx, dz);
  return length > 0.2 ? { ...center, tx: dx / length, tz: dz / length } : center;
}

/** Ground query with the runner's own height as a hint, so a bridge overhead is not mistaken for the path below it. */
export type RunningGround = (x: number, z: number, yHint: number) => number;
const PROFILE_STEP_METERS = 2;

/** Heights sampled in running order: each query is hinted by the previous one, exactly like a runner on the ground. */
export function runningHeights(path: readonly number[], cumulative: readonly number[], groundAt: RunningGround): (distance: number) => number {
  const end = cumulative[cumulative.length - 1], count = Math.max(2, Math.ceil(end / PROFILE_STEP_METERS) + 1);
  const heights = new Float64Array(count);
  let y = Infinity;
  for (let i = 0; i < count; i++) {
    const p = pointOnRunningPath(path, cumulative, end * i / (count - 1));
    heights[i] = y = groundAt(p.x, p.z, y);
  }
  return distance => {
    const at = Math.max(0, Math.min(1, distance / end)) * (count - 1), i = Math.min(count - 2, Math.floor(at));
    return heights[i] + (heights[i + 1] - heights[i]) * (at - i);
  };
}

function buildGates(path: readonly number[], cumulative: readonly number[], distanceMeters: number,
  heightAt: (distance: number) => number, bridgeSpans: RunningCourse['bridgeSpans']): SportGate[] {
  const splitMeters: number[] = [];
  for (let mark = SPLIT_METERS; mark < distanceMeters - 1; mark += SPLIT_METERS) splitMeters.push(mark);
  const distances = new Set<number>();
  for (let s = GATE_SPACING_METERS; s < distanceMeters - GATE_SPACING_METERS; s += GATE_SPACING_METERS) distances.add(s);
  for (const mark of splitMeters) distances.add(mark);
  distances.add(distanceMeters); // first/last coordinates coincide; only this final gate completes the loop
  const makeGate = (s: number, splitMetersAtGate?: number): SportGate => {
    const p = pointOnRunningPath(path, cumulative, s);
    // Gate orientation is perpendicular to the short-range path chord, not one side of a sharp OSM vertex.
    const gx = p.tz, gz = -p.tx;
    const ground = heightAt(s);
    const halfWidth = bridgeSpans.some(span => s >= span.from && s <= span.to) ? 0.75 : GATE_HALF_WIDTH_METERS;
    return {
      a: { x: p.x - gx * halfWidth, z: p.z - gz * halfWidth },
      b: { x: p.x + gx * halfWidth, z: p.z + gz * halfWidth },
      minY: ground - 0.8, maxY: ground + 3.2,
      ...(splitMetersAtGate === undefined ? {} : { splitMeters: splitMetersAtGate }),
    };
  };
  const isTraversable = (s: number, gate: SportGate): boolean => {
    const from = pointOnRunningPath(path, cumulative, Math.max(0, s - 4));
    const to = pointOnRunningPath(path, cumulative, Math.min(distanceMeters, s + 4));
    const a: SportPosition = { x: from.x, z: from.z, y: heightAt(Math.max(0, s - 4)) };
    const b: SportPosition = { x: to.x, z: to.z, y: heightAt(Math.min(distanceMeters, s + 4)) };
    return gateCrossing(a, b, gate) !== null;
  };
  const gates: { s: number; gate: SportGate }[] = [];
  for (const distance of [...distances].sort((a, b) => a - b)) {
    const split = splitMeters.find(mark => Math.abs(mark - distance) < 0.01);
    let s = distance, gate = makeGate(s, split);
    if (!isTraversable(s, gate)) {
      if (split === undefined) continue; // omit gates at hairpins where a runner would not cross the plane
      let found: { s: number; gate: SportGate } | null = null;
      for (let offset = 0.5; offset <= 8 && !found; offset += 0.5) for (const direction of [-1, 1]) {
        const candidateS = distance + offset * direction;
        if (candidateS <= 1 || candidateS >= distanceMeters - 1) continue;
        const candidate = makeGate(candidateS, split);
        if (isTraversable(candidateS, candidate)) { found = { s: candidateS, gate: candidate }; break; }
      }
      if (!found) return [];
      s = found.s; gate = found.gate;
    }
    gates.push({ s, gate });
  }
  return gates.sort((a, b) => a.s - b.s).map(entry => entry.gate);
}

/** Assemble a route strictly from walkable footgraph edges, not straight lines between authored anchors. */
export function buildRunningCourse(
  graph: RoadGraph,
  definition: RunningRouteDefinition,
  groundAt: RunningGround = () => 0,
): RunningCourse | null {
  if (!definition.id || !definition.anchors.length || !Number.isFinite(definition.expectedMeters) || definition.expectedMeters <= 0) return null;
  const routeGraph = runningGraphFor(graph);
  const canRun = (edge: number) => {
    if (!isRunningEdge(routeGraph, edge)) return false;
    const name = bridgeName(routeGraph, edge);
    if (bridgeSidewalk(routeGraph, edge)) return !!definition.bridgeWalks?.[name];
    return !definition.bridgeWalks || !(routeGraph.d.edges.flags[edge] & EDGE.BRIDGE) ||
      !RIVERSIDE_BRIDGES.has(name) || !!definition.bridgeWalks[name];
  };
  const anchors = [definition.start, ...definition.anchors];
  const snapped: EdgePos[] = [];
  for (const [lat, lon] of anchors) {
    const [x, z] = toLocal(lat, lon);
    const p = routeGraph.nearest(x, z, 'foot', MAX_SNAP_METERS, canRun);
    if (!p) return null;
    snapped.push(p);
  }
  const path: number[] = [];
  const spans: { name: string; first: number; last: number }[] = [];
  for (let i = 1; i < snapped.length; i++) {
    const segment = routeGraph.route(snapped[i - 1], snapped[i], 'foot', 400_000, canRun);
    if (!segment || segment.points.length < 4) return null;
    if (!definition.bridgeWalks) {
      for (let j = 0; j < segment.points.length; j += 2) appendPoint(path, segment.points[j], segment.points[j + 1]);
      continue;
    }
    for (const step of segment.steps) {
      if (Math.abs(step.s1 - step.s0) < 0.05) continue;
      const name = bridgeName(routeGraph, step.edge);
      const preference = definition.bridgeWalks[name];
      const points = preference && bridgeSidewalk(routeGraph, step.edge)
        ? bridgeWalkPoints(routeGraph, step, preference) : routeGraph.buildRoute('foot', [step], 0).points;
      const first = Math.max(0, path.length / 2 - 1);
      for (let j = 0; j < points.length; j += 2) appendPoint(path, points[j], points[j + 1]);
      if (preference && (routeGraph.d.edges.flags[step.edge] & EDGE.BRIDGE)) spans.push({ name, first, last: path.length / 2 - 1 });
    }
  }
  if (path.length < 6) return null;
  const cumulative = cumulativeLength(path);
  const distanceMeters = cumulative[cumulative.length - 1];
  const bridgeSpans = spans.map(({ name, first, last }) => ({ name, from: cumulative[first], to: cumulative[last] }));
  const ratio = distanceMeters / definition.expectedMeters;
  if (!Number.isFinite(distanceMeters) || ratio < MIN_SOURCE_RATIO || ratio > MAX_SOURCE_RATIO) return null;
  const splitMeters = Array.from({ length: Math.floor((distanceMeters - 1) / SPLIT_METERS) }, (_, i) => (i + 1) * SPLIT_METERS);
  const heightAt = runningHeights(path, cumulative, groundAt);
  const gates = buildGates(path, cumulative, distanceMeters, heightAt, bridgeSpans);
  if (!gates.length || splitMeters.some(mark => !gates.some(g => g.splitMeters === mark))) return null;
  const courseRoute: SportRoute = {
    id: definition.id, discipline: 'beh', gates, maxStep: 8,
    distanceMeters, splitMeters,
  };
  return { id: definition.id, title: definition.title, path, cumulative, distanceMeters,
    start: { x: path[0], z: path[1] }, heightAt, sportRoute: courseRoute, bridgeSpans };
}

/** Monotone nearest-path progress, restricted to a local window so loop crossings cannot jump kilometres. */
export function runningProgress(course: Pick<RunningCourse, 'path' | 'cumulative' | 'distanceMeters'>, x: number, z: number, previous: number): number {
  const lo = Math.max(0, previous - 8), hi = Math.min(course.distanceMeters, previous + 55);
  let best = previous, bestD2 = Infinity;
  for (let i = 0; i + 1 < course.cumulative.length; i++) {
    const s0 = course.cumulative[i], s1 = course.cumulative[i + 1];
    if (s1 < lo || s0 > hi) continue;
    const ax = course.path[i * 2], az = course.path[i * 2 + 1], bx = course.path[i * 2 + 2], bz = course.path[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const f = l2 > 1e-8 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const px = ax + dx * f, pz = az + dz * f, d2 = (x - px) ** 2 + (z - pz) ** 2;
    const s = s0 + (s1 - s0) * f;
    if (s >= lo && s <= hi && d2 < bestD2) { bestD2 = d2; best = s; }
  }
  return Math.max(previous, best);
}
