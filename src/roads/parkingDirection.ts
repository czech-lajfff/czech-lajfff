import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph } from './RoadGraph';

/** Podélné místo na jednosměrce. Kolmým stáním, mostům a obousměrným ulicím směr neměníme. */
export function parkingDirection(g: RoadGraph, x: number, z: number, h: number): number {
  const { edges, ways } = g.d;
  const p = g.nearest(x, z, null, 12, e => !(edges.flags[e] & EDGE.BRIDGE) &&
    !!(edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)));
  if (!p || p.dist > ways.w[edges.way[p.edge]] / 2 + 4) return h;
  const forward = g.allowed(p.edge, true, 'car');
  if (forward === g.allowed(p.edge, false, 'car')) return h;
  const along = Math.cos(h - g.pointAt(p.edge, p.s).h) * (forward ? 1 : -1);
  return along < -.7 ? h + Math.PI : h;
}
