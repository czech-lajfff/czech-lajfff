/** The pedestrian network is built only from currently loaded OSM paths. */
const WALKABLE = new Set(['footway', 'pedestrian', 'path', 'steps']);
const NODE_SNAP = 0.8;
const SPACING = 2.5;

interface QueueItem { readonly id: number; readonly priority: number }
function pushHeap(heap: QueueItem[], item: QueueItem): void {
  let i = heap.length; heap.push(item);
  while (i) { const p = (i - 1) >> 1; if (heap[p].priority <= item.priority) break; heap[i] = heap[p]; i = p; }
  heap[i] = item;
}
function popHeap(heap: QueueItem[]): QueueItem {
  const top = heap[0], last = heap.pop()!;
  if (heap.length) {
    let i = 0;
    while (true) {
      const l = i * 2 + 1, r = l + 1;
      if (l >= heap.length) break;
      const c = r < heap.length && heap[r].priority < heap[l].priority ? r : l;
      if (heap[c].priority >= last.priority) break;
      heap[i] = heap[c]; i = c;
    }
    heap[i] = last;
  }
  return top;
}

export interface ChasePoint { readonly x: number; readonly y: number; readonly z: number }
export interface WalkNode extends ChasePoint { readonly id: number; readonly edges: WalkEdge[] }
export interface WalkEdge { readonly to: number; readonly length: number }
export interface WalkGraph { readonly nodes: WalkNode[] }
export interface WalkPathSource { readonly id: number; readonly t: string; readonly p: ArrayLike<number>; readonly tunnel?: number }

export interface PathSurface { readonly y: number; readonly water: boolean }

/**
 * Builds a route network from loaded pedestrian paths at runtime. Short segments are checked against terrain
 * and collision data so the route cannot pass through a wall or water; paths connect only at reachable points.
 */
export function buildWalkGraph(
  roads: readonly WalkPathSource[],
  surfaceAt: (x: number, z: number, hint: number) => PathSurface,
  clearAt: (x: number, z: number, y: number) => boolean,
): WalkGraph {
  const steps = buildWalkGraphSteps(roads, surfaceAt, clearAt);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}

/** The same graph construction, with a pause point at every sampled path point. */
export function* buildWalkGraphSteps(
  roads: readonly WalkPathSource[],
  surfaceAt: (x: number, z: number, hint: number) => PathSurface,
  clearAt: (x: number, z: number, y: number) => boolean | undefined,
): Generator<void, WalkGraph> {
  const nodes: WalkNode[] = [];
  const buckets = new Map<string, number[]>();
  const edgeKeys = new Set<string>();
  const keyOf = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;

  const getNode = (x: number, y: number, z: number): number => {
    const bx = Math.round(x), bz = Math.round(z);
    let best = -1, bestD = NODE_SNAP;
    for (let ix = bx - 1; ix <= bx + 1; ix++) for (let iz = bz - 1; iz <= bz + 1; iz++) {
      for (const id of buckets.get(`${ix},${iz}`) ?? []) {
        const n = nodes[id], d = Math.hypot(n.x - x, n.z - z);
        if (d < bestD && Math.abs(n.y - y) <= 0.8) { bestD = d; best = id; }
      }
    }
    if (best >= 0) return best;
    const id = nodes.length;
    nodes.push({ id, x, y, z, edges: [] });
    const key = keyOf(x, z), list = buckets.get(key);
    if (list) list.push(id); else buckets.set(key, [id]);
    return id;
  };

  const connect = (a: number, b: number): void => {
    if (a === b) return;
    const ka = Math.min(a, b), kb = Math.max(a, b), key = `${ka}:${kb}`;
    if (edgeKeys.has(key)) return;
    const p = nodes[a], q = nodes[b], length = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    if (length < 0.05 || length > SPACING * 1.6) return;
    edgeKeys.add(key);
    p.edges.push({ to: b, length });
    q.edges.push({ to: a, length });
  };

  for (const road of roads) {
    yield;
    if (!WALKABLE.has(road.t) || road.tunnel || road.p.length < 4) continue;
    let previous: number | null = null;
    for (let i = 0; i + 3 < road.p.length; i += 2) {
      const ax = road.p[i], az = road.p[i + 1], bx = road.p[i + 2], bz = road.p[i + 3];
      const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / SPACING));
      for (let j = 0; j <= count; j++) {
        yield;
        if (i > 0 && j === 0) continue;
        const f = j / count, x = ax + (bx - ax) * f, z = az + (bz - az) * f;
        const hint = previous === null ? 0 : nodes[previous].y;
        const ground = surfaceAt(x, z, hint);
        yield;
        if (ground.water || !Number.isFinite(ground.y) || !(yield* waitForClear(clearAt, x, z, ground.y))) { previous = null; continue; }
        yield;
        const id = getNode(x, ground.y, z);
        if (previous !== null) {
          const a = nodes[previous], b = nodes[id];
          if (Math.abs(b.y - a.y) <= 0.8 && (yield* segmentClearSteps(a, b, clearAt))) connect(previous, id);
          else if (Math.abs(b.y - a.y) > 0.8) previous = null;
        }
        previous = id;
      }
    }
  }
  return { nodes };
}

function* waitForClear(clearAt: (x: number, z: number, y: number) => boolean | undefined, x: number, z: number, y: number): Generator<void, boolean> {
  for (;;) { const clear = clearAt(x, z, y); if (clear !== undefined) return clear; yield; }
}

function* segmentClearSteps(a: ChasePoint, b: ChasePoint, clearAt: (x: number, z: number, y: number) => boolean | undefined): Generator<void, boolean> {
  const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 0.75));
  for (let i = 1; i < count; i++) {
    yield;
    const f = i / count;
    if (!(yield* waitForClear(clearAt, a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, a.y + (b.y - a.y) * f))) return false;
  }
  return true;
}

export function nearestWalkNode(graph: WalkGraph, p: Pick<ChasePoint, 'x' | 'y' | 'z'>, maxDist: number): number | null {
  let id: number | null = null, best = maxDist;
  for (const n of graph.nodes) {
    const d = Math.hypot(n.x - p.x, n.y - p.y, n.z - p.z);
    if (d < best) { id = n.id; best = d; }
  }
  return id;
}

/** A* on the freshly built pedestrian graph; returns node IDs including both endpoints. */
export function walkRoute(graph: WalkGraph, from: number, to: number): number[] | null {
  if (!graph.nodes[from] || !graph.nodes[to]) return null;
  if (from === to) return [from];
  const n = graph.nodes.length, cost = new Float64Array(n); cost.fill(Infinity); cost[from] = 0;
  const prev = new Int32Array(n); prev.fill(-1);
  const open: { id: number; priority: number }[] = [];
  const push = (id: number, priority: number) => {
    let i = open.length; open.push({ id, priority });
    while (i) { const p = (i - 1) >> 1; if (open[p].priority <= priority) break; open[i] = open[p]; i = p; }
    open[i] = { id, priority };
  };
  const pop = () => {
    const top = open[0], last = open.pop()!;
    if (open.length) {
      let i = 0;
      while (true) {
        const l = i * 2 + 1, r = l + 1;
        if (l >= open.length) break;
        const c = r < open.length && open[r].priority < open[l].priority ? r : l;
        if (open[c].priority >= last.priority) break;
        open[i] = open[c]; i = c;
      }
      open[i] = last;
    }
    return top;
  };
  const heuristic = (id: number) => {
    const a = graph.nodes[id], b = graph.nodes[to];
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  };
  push(from, heuristic(from));
  while (open.length) {
    const item = pop(), id = item.id;
    if (id === to) break;
    if (item.priority > cost[id] + heuristic(id) + 1e-6) continue;
    for (const edge of graph.nodes[id].edges) {
      const next = cost[id] + edge.length;
      if (next >= cost[edge.to]) continue;
      cost[edge.to] = next; prev[edge.to] = id; push(edge.to, next + heuristic(edge.to));
    }
  }
  if (prev[to] < 0) return null;
  const path = [to];
  for (let id = to; id !== from;) { id = prev[id]; if (id < 0) return null; path.push(id); }
  return path.reverse();
}

/** Dijkstra distances used to select a reachable destination instead of a fixed waypoint list. */
export function walkDistances(graph: WalkGraph, from: number, maxDistance = 250): Float64Array {
  const dist = new Float64Array(graph.nodes.length); dist.fill(Infinity);
  if (!graph.nodes[from]) return dist;
  dist[from] = 0;
  const open: QueueItem[] = [{ id: from, priority: 0 }];
  while (open.length) {
    const current = popHeap(open);
    if (current.priority !== dist[current.id] || current.priority > maxDistance) continue;
    for (const e of graph.nodes[current.id].edges) {
      const next = current.priority + e.length;
      if (next < dist[e.to] && next <= maxDistance) { dist[e.to] = next; pushHeap(open, { id: e.to, priority: next }); }
    }
  }
  return dist;
}

/** Dijkstra search that can be paused between graph expansions. */
export class IncrementalWalkDistances {
  private readonly distances = new Map<number, number>();
  private readonly previous = new Map<number, number>();
  private readonly open: QueueItem[] = [];

  constructor(private readonly graph: WalkGraph, private readonly from: number, private readonly maxDistance = Infinity) {
    if (graph.nodes[from]) { this.distances.set(from, 0); pushHeap(this.open, { id: from, priority: 0 }); }
  }

  /** Returns true only after all reachable nodes have been processed. */
  advance(deadline: number, now: () => number = () => performance.now()): boolean {
    while (this.open.length && now() < deadline) {
      const current = popHeap(this.open);
      if (current.priority !== this.distances.get(current.id) || current.priority > this.maxDistance) continue;
      for (const edge of this.graph.nodes[current.id].edges) {
        const next = current.priority + edge.length;
        if (next >= (this.distances.get(edge.to) ?? Infinity) || next > this.maxDistance) continue;
        this.distances.set(edge.to, next); this.previous.set(edge.to, current.id);
        pushHeap(this.open, { id: edge.to, priority: next });
      }
    }
    return this.open.length === 0;
  }

  distanceTo(id: number): number { return this.distances.get(id) ?? Infinity; }

  /** Valid after completion; the path runs from the search origin to id. */
  routeTo(id: number): number[] | null {
    if (!this.distances.has(id)) return null;
    const result = [id];
    while (id !== this.from) {
      const prev = this.previous.get(id);
      if (prev === undefined) return null;
      result.push(prev); id = prev;
    }
    return result.reverse();
  }
}

export function chooseWalkDestination(graph: WalkGraph, from: number, random: () => number, minDistance = 55, maxDistance = 225): number | null {
  const distances = walkDistances(graph, from, maxDistance);
  const choices: number[] = [];
  for (const node of graph.nodes) if (distances[node.id] >= minDistance && distances[node.id] <= maxDistance) choices.push(node.id);
  if (!choices.length) return null;
  return choices[Math.min(choices.length - 1, Math.floor(Math.max(0, Math.min(0.999999, random())) * choices.length))];
}

export function walkPathLength(graph: WalkGraph, route: readonly number[]): number {
  let length = 0;
  for (let i = 1; i < route.length; i++) {
    const node = graph.nodes[route[i - 1]];
    length += node.edges.find(e => e.to === route[i])?.length ?? 0;
  }
  return length;
}
