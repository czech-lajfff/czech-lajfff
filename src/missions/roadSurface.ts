import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Collision } from '../world/Collision';
import type { Point } from './MissionRunner';

/** Na křížení určuje úroveň vybraná hrana. Bod může ležet i vedle její osy. */
export function roadSurface(collision: Collision, graph: RoadGraph, edge: number, at: Point) {
  return graph.d.edges.flags[edge] & EDGE.BRIDGE
    ? collision.groundAt(at.x, at.z)
    : collision.streetAt(at.x, at.z);
}
