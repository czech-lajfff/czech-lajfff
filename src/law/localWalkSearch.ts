import type { ChasePoint, PathSurface, WalkNode } from '../sports/chaseLogic';

/** Collision and terrain operations needed by the local pedestrian search. */
export interface LocalWalkSurface {
  groundAt(x: number, z: number, hint: number): PathSurface;
  clearAt(x: number, z: number, y: number): boolean | undefined;
  setDeadline?(deadline: number): void;
}

interface Entry { key: number; score: number }
interface PendingCell {
  id: number; x: number; z: number; worldX: number; worldZ: number; dx: number; dz: number;
  originY: number; y: number; middleY: number; cost: number; previous: number; stage: number;
}
function advanceCell(cell: PendingCell, surface: LocalWalkSurface): 'next' | 'wait' | 'blocked' | 'ready' {
  if (cell.stage === 0) {
    const ground = surface.groundAt(cell.worldX, cell.worldZ, cell.originY);
    if (ground.water || !Number.isFinite(ground.y) || Math.abs(ground.y - cell.originY) > 0.35) return 'blocked';
    cell.y = ground.y; cell.stage = 1; return 'next';
  }
  if (cell.stage === 1) {
    const mid = surface.groundAt(cell.worldX - cell.dx * 0.5, cell.worldZ - cell.dz * 0.5, cell.originY);
    if (mid.water || !Number.isFinite(mid.y) || Math.abs(mid.y - cell.originY) > 0.35 || Math.abs(cell.y - mid.y) > 0.35) return 'blocked';
    cell.middleY = mid.y; cell.stage = 2; return 'next';
  }
  const clear = cell.stage === 2
    ? surface.clearAt(cell.worldX - cell.dx * 0.5, cell.worldZ - cell.dz * 0.5, cell.middleY)
    : surface.clearAt(cell.worldX, cell.worldZ, cell.y);
  if (clear === undefined) return 'wait';
  if (!clear) return 'blocked';
  if (cell.stage === 2) { cell.stage = 3; return 'next'; }
  return 'ready';
}
const WIDTH = 61, RADIUS = 30;
/** Dosah hledání k souvislé síti cest tam, kde jsou poblíž jen osamocené kousky pěšin (Letenské sady). */
export const WIDE_SEARCH_RADIUS = 60;
const key = (x: number, z: number) => (z + RADIUS) * WIDTH + x + RADIUS;
const coords = (id: number) => ({ x: id % WIDTH - RADIUS, z: Math.floor(id / WIDTH) - RADIUS });

/** Incremental A* over a one-metre grid in a 60 m square centred on the start. */
export class LocalWalkSearch {
  private readonly costs = new Float64Array(WIDTH * WIDTH).fill(Infinity);
  private readonly heights = new Float64Array(WIDTH * WIDTH);
  private readonly previous = new Int32Array(WIDTH * WIDTH).fill(-1);
  private readonly open: Entry[] = [];
  private readonly startKey = key(0, 0);
  private readonly goalX: number;
  private readonly goalZ: number;
  private outcome: ChasePoint[] | null | undefined;
  private expanding: { x: number; z: number; y: number; cost: number; next: number } | null = null;
  private pending: PendingCell | null = null;

  constructor(private readonly start: ChasePoint, private readonly goal: ChasePoint, private readonly surface: LocalWalkSurface) {
    this.goalX = Math.round(goal.x - start.x); this.goalZ = Math.round(goal.z - start.z);
    if (Math.abs(this.goalX) > RADIUS || Math.abs(this.goalZ) > RADIUS) { this.outcome = null; return; }
    this.costs[this.startKey] = 0; this.heights[this.startKey] = start.y;
    this.push({ key: this.startKey, score: Math.hypot(this.goalX, this.goalZ) });
  }

  /** Returns undefined while searching; null means that no route exists. */
  advance(deadline: number, now: () => number = () => performance.now()): ChasePoint[] | null | undefined {
    this.surface.setDeadline?.(deadline);
    if (this.outcome !== undefined) return this.outcome;
    while ((this.open.length || this.expanding || this.pending) && now() < deadline) {
      if (this.pending) {
        const cell = this.pending, status = advanceCell(cell, this.surface);
        if (status === 'wait') return undefined;
        if (status === 'next') continue;
        this.pending = null;
        if (status === 'blocked') continue;
        this.costs[cell.id] = cell.cost; this.heights[cell.id] = cell.y; this.previous[cell.id] = cell.previous;
        this.push({ key: cell.id, score: cell.cost + Math.hypot(this.goalX - cell.x, this.goalZ - cell.z) });
        continue;
      }
      if (this.expanding) {
        const current = this.expanding;
        const [dx, dz] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)[current.next++];
        if (current.next === 4) this.expanding = null;
        const x = current.x + dx, z = current.z + dz;
        if (Math.abs(x) > RADIUS || Math.abs(z) > RADIUS) continue;
        const id = key(x, z), nextCost = current.cost + 1;
        if (nextCost >= this.costs[id]) continue;
        this.pending = { id, x, z, worldX: this.start.x + x, worldZ: this.start.z + z, dx, dz,
          originY: current.y, y: 0, middleY: 0, cost: nextCost, previous: key(current.x, current.z), stage: 0 };
        continue;
      }
      const current = this.pop(), p = coords(current.key), cost = this.costs[current.key];
      if (current.score > cost + Math.hypot(this.goalX - p.x, this.goalZ - p.z) + 1e-6) continue;
      if (p.x === this.goalX && p.z === this.goalZ) {
        const path: ChasePoint[] = [];
        for (let id = current.key; id !== -1; id = this.previous[id]) {
          const c = coords(id); path.push({ x: this.start.x + c.x, y: this.heights[id], z: this.start.z + c.z });
        }
        path.reverse();
        // The graph node need not coincide with the rounded grid cell.
        const last = path[path.length - 1];
        const midX = (last.x + this.goal.x) / 2, midZ = (last.z + this.goal.z) / 2;
        const mid = this.surface.groundAt(midX, midZ, last.y);
        if (mid.water || Math.abs(last.y - mid.y) > 0.35 || Math.abs(mid.y - this.goal.y) > 0.35) {
          this.outcome = null; return null;
        }
        const middleClear = this.surface.clearAt(midX, midZ, mid.y);
        if (middleClear === undefined) { this.push(current); return undefined; }
        if (!middleClear) { this.outcome = null; return null; }
        const goalClear = this.surface.clearAt(this.goal.x, this.goal.z, this.goal.y);
        if (goalClear === undefined) { this.push(current); return undefined; }
        if (!goalClear) { this.outcome = null; return null; }
        path.push(this.goal); this.outcome = path; return path;
      }
      this.expanding = { x: p.x, z: p.z, y: this.heights[current.key], cost, next: 0 };
    }
    if (!this.open.length && !this.expanding && !this.pending) this.outcome = null;
    return this.outcome;
  }

  private push(entry: Entry): void {
    let i = this.open.length; this.open.push(entry);
    while (i > 0) { const p = (i - 1) >> 1; if (this.open[p].score <= entry.score) break; this.open[i] = this.open[p]; i = p; }
    this.open[i] = entry;
  }

  private pop(): Entry {
    const top = this.open[0], last = this.open.pop()!;
    if (this.open.length) {
      let i = 0;
      while (i * 2 + 1 < this.open.length) {
        const l = i * 2 + 1, r = l + 1, c = r < this.open.length && this.open[r].score < this.open[l].score ? r : l;
        if (this.open[c].score >= last.score) break;
        this.open[i] = this.open[c]; i = c;
      }
      this.open[i] = last;
    }
    return top;
  }
}

/** Searches the grid once for any reachable graph node, with work split across frames. */
export class LocalGraphSearch {
  private readonly goals = new Map<number, WalkNode[]>();
  private readonly remainingGoals = new Set<number>();
  private readonly rejected = new Set<number>();
  private readonly width: number;
  private readonly costs: Float64Array;
  private readonly heights: Float64Array;
  private readonly previous: Int32Array;
  private readonly open: Entry[] = [];
  private scan = 0;
  private minX = Infinity; private maxX = -Infinity;
  private minZ = Infinity; private maxZ = -Infinity;
  private started = false;
  private result: { node: WalkNode; path: ChasePoint[] } | null | undefined;
  private resultCell = -1;
  private expanding: { x: number; z: number; y: number; cost: number; next: number } | null = null;
  private pending: PendingCell | null = null;

  constructor(private readonly start: ChasePoint, private readonly nodes: readonly WalkNode[], private readonly surface: LocalWalkSurface,
    private readonly radius = RADIUS) {
    this.width = radius * 2 + 1;
    const cells = this.width * this.width;
    this.costs = new Float64Array(cells).fill(Infinity); this.heights = new Float64Array(cells); this.previous = new Int32Array(cells).fill(-1);
  }

  private key(x: number, z: number): number { return (z + this.radius) * this.width + x + this.radius; }
  private coords(id: number): { x: number; z: number } { return { x: id % this.width - this.radius, z: Math.floor(id / this.width) - this.radius }; }

  /** Exclude a graph node that belongs to a component already considered. */
  exclude(id: number): void { this.rejected.add(id); this.remainingGoals.delete(id); }

  /** Continue when the endpoint has no usable graph route. */
  reject(): void {
    if (!this.result) return;
    this.exclude(this.result.node.id); this.result = undefined;
    const p = this.coords(this.resultCell);
    this.push({ key: this.resultCell, score: this.costs[this.resultCell] + this.heuristic(p.x, p.z) });
    this.resultCell = -1;
  }

  advance(deadline: number, now: () => number = () => performance.now()): { node: WalkNode; path: ChasePoint[] } | null | undefined {
    this.surface.setDeadline?.(deadline);
    if (this.result !== undefined) return this.result;
    while (this.scan < this.nodes.length && now() < deadline) {
      const node = this.nodes[this.scan++], x = Math.round(node.x - this.start.x), z = Math.round(node.z - this.start.z);
      if (Math.abs(x) > this.radius || Math.abs(z) > this.radius) continue;
      if (!this.rejected.has(node.id)) this.remainingGoals.add(node.id);
      const id = this.key(x, z), list = this.goals.get(id);
      if (list) list.push(node); else this.goals.set(id, [node]);
      this.minX = Math.min(this.minX, x); this.maxX = Math.max(this.maxX, x);
      this.minZ = Math.min(this.minZ, z); this.maxZ = Math.max(this.maxZ, z);
    }
    if (this.scan < this.nodes.length) return undefined;
    if (!this.remainingGoals.size) return this.result = null;
    if (!this.started) {
      this.started = true;
      if (!this.goals.size) return this.result = null;
      const id = this.key(0, 0); this.costs[id] = 0; this.heights[id] = this.start.y;
      this.push({ key: id, score: this.heuristic(0, 0) });
    }
    while ((this.open.length || this.expanding || this.pending) && now() < deadline) {
      if (this.pending) {
        const cell = this.pending, status = advanceCell(cell, this.surface);
        if (status === 'wait') return undefined;
        if (status === 'next') continue;
        this.pending = null;
        if (status === 'blocked') continue;
        this.costs[cell.id] = cell.cost; this.heights[cell.id] = cell.y; this.previous[cell.id] = cell.previous;
        this.push({ key: cell.id, score: cell.cost + this.heuristic(cell.x, cell.z) });
        continue;
      }
      if (this.expanding) {
        const current = this.expanding;
        const [dx, dz] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)[current.next++];
        if (current.next === 4) this.expanding = null;
        const x = current.x + dx, z = current.z + dz;
        if (Math.abs(x) > this.radius || Math.abs(z) > this.radius) continue;
        const id = this.key(x, z), nextCost = current.cost + 1;
        if (nextCost >= this.costs[id]) continue;
        this.pending = { id, x, z, worldX: this.start.x + x, worldZ: this.start.z + z, dx, dz,
          originY: current.y, y: 0, middleY: 0, cost: nextCost, previous: this.key(current.x, current.z), stage: 0 };
        continue;
      }
      const current = this.pop(), p = this.coords(current.key), cost = this.costs[current.key];
      if (current.score > cost + this.heuristic(p.x, p.z) + 1e-6) continue;
      const worldX = this.start.x + p.x, worldZ = this.start.z + p.z, y = this.heights[current.key];
      for (const node of this.goals.get(current.key) ?? []) {
        if (this.rejected.has(node.id)) continue;
        const mx = (worldX + node.x) / 2, mz = (worldZ + node.z) / 2, mid = this.surface.groundAt(mx, mz, y);
        if (mid.water || !Number.isFinite(mid.y) || Math.abs(y - mid.y) > 0.35 || Math.abs(mid.y - node.y) > 0.35) continue;
        const middleClear = this.surface.clearAt(mx, mz, mid.y);
        if (middleClear === undefined) { this.push(current); return undefined; }
        if (!middleClear) continue;
        const goalClear = this.surface.clearAt(node.x, node.z, node.y);
        if (goalClear === undefined) { this.push(current); return undefined; }
        if (!goalClear) continue;
        const path: ChasePoint[] = [];
        for (let id = current.key; id !== -1; id = this.previous[id]) {
          const c = this.coords(id); path.push({ x: this.start.x + c.x, y: this.heights[id], z: this.start.z + c.z });
        }
        path.reverse(); path.push(node); this.resultCell = current.key;
        return this.result = { node, path };
      }
      this.expanding = { x: p.x, z: p.z, y, cost, next: 0 };
    }
    if (!this.open.length && !this.expanding && !this.pending) this.result = null;
    return this.result;
  }

  private heuristic(x: number, z: number): number {
    const dx = Math.max(this.minX - x, 0, x - this.maxX), dz = Math.max(this.minZ - z, 0, z - this.maxZ);
    return Math.hypot(dx, dz);
  }
  private push(entry: Entry): void {
    let i = this.open.length; this.open.push(entry);
    while (i > 0) { const p = (i - 1) >> 1; if (this.open[p].score <= entry.score) break; this.open[i] = this.open[p]; i = p; }
    this.open[i] = entry;
  }
  private pop(): Entry {
    const top = this.open[0], last = this.open.pop()!;
    if (this.open.length) {
      let i = 0;
      while (i * 2 + 1 < this.open.length) {
        const l = i * 2 + 1, r = l + 1, c = r < this.open.length && this.open[r].score < this.open[l].score ? r : l;
        if (this.open[c].score >= last.score) break;
        this.open[i] = this.open[c]; i = c;
      }
      this.open[i] = last;
    }
    return top;
  }
}
