import { nearestWalkNode, walkDistances, walkRoute, type ChasePoint, type WalkGraph } from '../sports/chaseLogic';

/** Směr kamery je vodorovný jednotkový vektor; za hranicí kužele 100° je bod mimo záběr. */
export interface CameraDirection { x: number; z: number }
const OUTSIDE_VIEW = Math.cos(50 * Math.PI / 180);
function outsideView(point: ChasePoint, camera: ChasePoint, direction: CameraDirection): boolean {
  const dx = point.x - camera.x, dz = point.z - camera.z;
  const d = Math.hypot(dx, dz), heading = Math.hypot(direction.x, direction.z);
  return d > 0 && heading > 0 && (dx * direction.x + dz * direction.z) / (d * heading) < OUTSIDE_VIEW;
}
/** Nearby sidewalk nodes ordered by distance, excluding blocked approaches to the player. */
function playerNodes(graph: WalkGraph, player: ChasePoint): number[] {
  return graph.nodes.filter(n => Math.hypot(n.x - player.x, n.y - player.y, n.z - player.z) <= 25)
    .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))
    .map(n => n.id);
}
/** Try nearby connected components rather than relying on a single nearest node. */
export function patrolSpawn(graph: WalkGraph, player: ChasePoint, camera: ChasePoint, direction: CameraDirection,
  clear: (a: ChasePoint, b: ChasePoint) => boolean = () => true): number | null {
  const visited = new Set<number>();
  for (const goal of playerNodes(graph, player)) {
    if (visited.has(goal) || !clear(graph.nodes[goal], player)) continue;
    const distances = walkDistances(graph, goal, Infinity);
    for (const node of graph.nodes) if (Number.isFinite(distances[node.id])) visited.add(node.id);
    let best: number | null = null, bestDistance = Infinity;
    for (const n of graph.nodes) {
      const distance = Math.hypot(n.x - player.x, n.z - player.z);
      if (distance < 40 || distance > 70 || !Number.isFinite(distances[n.id]) || !outsideView(n, camera, direction)) continue;
      if (distance < bestDistance) { best = n.id; bestDistance = distance; }
    }
    if (best !== null) return best;
  }
  return null;
}
export function routeToPlayer(graph: WalkGraph, officer: ChasePoint, player: ChasePoint,
  clear: (a: ChasePoint, b: ChasePoint) => boolean = () => true): number[] | null {
  const from = nearestWalkNode(graph, officer, 5);
  if (from === null) return null;
  const distances = walkDistances(graph, from, 1000);
  for (const goal of playerNodes(graph, player)) {
    if (!Number.isFinite(distances[goal]) || !clear(graph.nodes[goal], player)) continue;
    const route = walkRoute(graph, from, goal);
    if (route) return route;
  }
  return null;
}
/** Odchod vede na nejbližší dosažitelný uzel mimo záběr, nejméně 40 m od hráče. */
export function routeAway(graph: WalkGraph, officer: ChasePoint, player: ChasePoint, camera: ChasePoint, direction: CameraDirection): number[] | null {
  const from = nearestWalkNode(graph, officer, 5);
  if (from === null) return null;
  const distances = walkDistances(graph, from, 1000);
  let to: number | null = null, best = Infinity;
  for (const node of graph.nodes) {
    if (Math.hypot(node.x - player.x, node.z - player.z) < 40 || !outsideView(node, camera, direction)) continue;
    if (distances[node.id] < best) { best = distances[node.id]; to = node.id; }
  }
  return to === null ? null : walkRoute(graph, from, to);
}
