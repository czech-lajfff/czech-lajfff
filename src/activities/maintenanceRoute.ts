import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph, RouteStep } from '../roads/RoadGraph';
import type { WorkSegment } from './maintenanceLogic';

const STREETS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']);
const workEdge = (g: RoadGraph, e: number): boolean =>
  STREETS.has(g.className(e)) && g.d.ways.w[g.wayOf(e)] >= 3.5 && !(g.d.edges.flags[e] & EDGE.BRIDGE);
const within = (value: number, max: number) => value >= 0 && value <= max + 0.001;

export function prepareWorkRoute(g: RoadGraph, steps: RouteStep[]) {
  const edges = new Set<number>();
  const segments: WorkSegment[] = [], lengths: number[] = [];
  const arrows: { x: number; z: number; dx: number; dz: number }[] = [];
  let end = -1, meters = 0, roadTime = 0, fingerprint = 0, arrowAt = 18;
  const lines: number[][] = [];
  if (!steps.length || steps.length > 32) return null;
  for (const [i, s] of steps.entries()) {
    const { edge: e, forward, s0, s1 } = s, { a, b, len } = g.d.edges;
    if (edges.has(e) || !workEdge(g, e) || !g.allowed(e, forward, 'car') ||
        !within(s0, len[e]) || !within(s1, len[e]) || (forward ? s1 <= s0 : s1 >= s0)) return null;
    if (i > 0 && (end !== (forward ? a[e] : b[e]) || s0 !== (forward ? 0 : len[e]))) return null;
    if (i < steps.length - 1 && s1 !== (forward ? len[e] : 0)) return null;
    end = forward ? b[e] : a[e];
    edges.add(e);
    const line = g.buildRoute('car', [s], 0).points;
    lines.push(line);
    const radius = g.d.ways.w[g.wayOf(e)] / 2 + 0.12;
    let offset = 0;
    for (let k = 2; k < line.length; k += 2) {
      const x = line[k - 2], z = line[k - 1], dx = line[k] - x, dz = line[k + 1] - z;
      const length = Math.hypot(dx, dz);
      if (length < 0.001) continue;
      segments.push({ step: i, x, z, dx: dx / length, dz: dz / length, length, offset, radius });
      while (arrowAt < meters + offset + length) {
        const t = (arrowAt - meters - offset) / length;
        arrows.push({ x: x + dx * t, z: z + dz * t, dx: dx / length, dz: dz / length });
        arrowAt += 45;
      }
      offset += length;
      fingerprint = Math.imul(fingerprint ^ Math.round(x * 100), 16777619) ^ Math.round(z * 100);
    }
    const last = line.length - 2;
    fingerprint = Math.imul(fingerprint ^ Math.round(line[last] * 100), 16777619) ^ Math.round(line[last + 1] * 100);
    lengths.push(offset);
    meters += offset;
    roadTime += g.cost(e, forward, offset, 'car');
  }
  return meters >= 180 && meters <= 850 ? { steps, meters, roadTime, fingerprint, segments, lengths, lines, arrows } : null;
}

export type WorkRoute = NonNullable<ReturnType<typeof prepareWorkRoute>>;

/** Nabídka poblíž hráče. Jen průjezdné ulice, bez dálnic, pěších zón a mostovek nad jinými hranami. */
export function planWorkRoute(g: RoadGraph, x: number, z: number, winter: boolean): WorkRoute | null {
  const start = g.nearest(x, z, 'car', 50, e => workEdge(g, e) && g.d.edges.len[e] >= 22);
  if (!start) return null;
  const ends = g.edgesNear(start.x, start.z, 450, e => workEdge(g, e) && g.d.edges.len[e] >= 12)
    .map(edge => {
      const s = g.d.edges.len[edge] / 2, pos = g.pointAt(edge, s);
      const dist = Math.hypot(pos.x - start.x, pos.z - start.z);
      const major = ['primary', 'secondary', 'tertiary'].includes(g.className(edge));
      return { ...pos, edge, s, dist, score: Math.abs(340 - dist) + (winter && !major ? 120 : 0) };
    }).filter(e => e.dist >= 180 && e.dist <= 450).sort((a, b) => a.score - b.score || a.edge - b.edge);
  for (const target of ends.slice(0, 16)) {
    const route = g.route(start, target, 'car', 2200);
    if (!route) continue;
    const steps = route.steps.filter(s => Math.abs(s.s1 - s.s0) > 0.05);
    const plan = prepareWorkRoute(g, steps);
    if (plan && plan.lengths[0] >= 7) return plan;
  }
  return null;
}
