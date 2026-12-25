import { IncrementalWalkDistances, type ChasePoint, type WalkGraph, type WalkNode } from '../sports/chaseLogic';
import { LocalGraphSearch, WIDE_SEARCH_RADIUS, type LocalWalkSurface } from './localWalkSearch';
import type { CameraDirection } from './arrestRoute';

export interface PatrolApproach {
  spawn: WalkNode;
  graphRoute: number[];
  visibleFallback?: boolean;
  /** The local path runs from the graph endpoint back to the player. */
  localRoute: ChasePoint[];
}

/** Plans a connected off-screen spawn and the entire approach in resumable slices. */
export class PatrolApproachPlan {
  private readonly local: LocalGraphSearch;
  private endpoint: { node: WalkNode; path: ChasePoint[] } | null = null;
  private distances: IncrementalWalkDistances | null = null;
  private scan = 0;
  private best: WalkNode | null = null;
  private bestDistance = Infinity;
  private fallback: WalkNode | null = null;
  private fallbackDistance = Infinity;
  private savedFallback: PatrolApproach | null = null;
  private savedFallbackDistance = Infinity;
  private visible: WalkNode | null = null;
  private visibleDistance = -Infinity;
  private savedVisible: PatrolApproach | null = null;
  private savedVisibleDistance = -Infinity;
  private localDistance = 0;
  private result: PatrolApproach | null | undefined;

  constructor(private readonly graph: WalkGraph, private readonly player: ChasePoint,
    private readonly camera: ChasePoint, private readonly direction: CameraDirection, surface: LocalWalkSurface,
    private readonly fromNode: number | null = null, private readonly allowVisible = false) {
    // Širší hledání je dražší: jen v posledním stupni příchodu a pro hlídku, která už je na cestě.
    this.local = new LocalGraphSearch(player, graph.nodes, surface, allowVisible || fromNode !== null ? WIDE_SEARCH_RADIUS : undefined);
  }

  advance(deadline: number, now: () => number = () => performance.now()): PatrolApproach | null | undefined {
    if (this.result !== undefined) return this.result;
    while (now() < deadline) {
      if (!this.endpoint) {
        const endpoint = this.local.advance(deadline, now);
        if (endpoint === undefined) return undefined;
        if (!endpoint) return this.result = this.savedFallback ?? this.savedVisible;
        this.endpoint = endpoint;
        this.localDistance = 0;
        for (let i = 1; i < endpoint.path.length; i++) {
          const a = endpoint.path[i - 1], b = endpoint.path[i];
          this.localDistance += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        }
        this.distances = new IncrementalWalkDistances(this.graph, endpoint.node.id);
      }
      if (!this.distances!.advance(deadline, now)) return undefined;
      if (this.fromNode !== null) {
        const from = this.graph.nodes[this.fromNode];
        if (from && Number.isFinite(this.distances!.distanceTo(from.id))) this.best = from;
      }
      while (this.scan < this.graph.nodes.length && now() < deadline) {
        const node = this.graph.nodes[this.scan++];
        const pathDistance = this.distances!.distanceTo(node.id);
        if (Number.isFinite(pathDistance)) this.local.exclude(node.id);
        if (this.fromNode !== null) continue;
        const distance = Math.hypot(node.x - this.player.x, node.z - this.player.z);
        const dx = node.x - this.camera.x, dz = node.z - this.camera.z;
        const length = Math.hypot(dx, dz) * Math.hypot(this.direction.x, this.direction.z);
        if (!Number.isFinite(pathDistance)) continue;
        const inView = length === 0 || (dx * this.direction.x + dz * this.direction.z) / length >= Math.cos(50 * Math.PI / 180);
        if (inView) {
          if (this.allowVisible && distance >= 90 && pathDistance + this.localDistance <= 200 && distance > this.visibleDistance) {
            this.visible = node; this.visibleDistance = distance;
          }
          continue;
        }
        if (distance < 40) continue;
        if (distance <= 70 && pathDistance < this.bestDistance) { this.best = node; this.bestDistance = pathDistance; }
        if (distance > 70 && pathDistance + this.localDistance <= (this.allowVisible ? 200 : 150) && pathDistance < this.fallbackDistance) {
          this.fallback = node; this.fallbackDistance = pathDistance;
        }
      }
      if (this.scan < this.graph.nodes.length) return undefined;
      if (this.best) {
        const route = this.distances!.routeTo(this.best.id);
        if (route) return this.result = { spawn: this.best, graphRoute: route.reverse(), localRoute: this.endpoint.path.slice().reverse() };
      }
      if (this.fallback && this.fallbackDistance + this.localDistance < this.savedFallbackDistance) {
        const route = this.distances!.routeTo(this.fallback.id);
        if (route) {
          this.savedFallback = { spawn: this.fallback, graphRoute: route.reverse(), localRoute: this.endpoint.path.slice().reverse() };
          this.savedFallbackDistance = this.fallbackDistance + this.localDistance;
        }
      }
      if (this.visible && this.visibleDistance > this.savedVisibleDistance) {
        const route = this.distances!.routeTo(this.visible.id);
        if (route) {
          this.savedVisible = { spawn: this.visible, graphRoute: route.reverse(), localRoute: this.endpoint.path.slice().reverse(), visibleFallback: true };
          this.savedVisibleDistance = this.visibleDistance;
        }
      }
      this.local.reject(); this.endpoint = null; this.distances = null;
      this.scan = 0; this.best = null; this.bestDistance = Infinity; this.fallback = null; this.fallbackDistance = Infinity; this.visible = null; this.visibleDistance = -Infinity;
    }
    return undefined;
  }
}

/** Incrementally chooses the nearest connected off-screen departure. */
export class PatrolDeparturePlan {
  private scan = 0;
  private from: WalkNode | null = null;
  private nearest = 5;
  private distances: IncrementalWalkDistances | null = null;
  private best: WalkNode | null = null;
  private bestDistance = Infinity;
  private result: number[] | null | undefined;

  constructor(private readonly graph: WalkGraph, private readonly officer: ChasePoint,
    private readonly player: ChasePoint, private readonly camera: ChasePoint, private readonly direction: CameraDirection) {}

  advance(deadline: number, now: () => number = () => performance.now()): number[] | null | undefined {
    if (this.result !== undefined) return this.result;
    if (!this.distances) {
      while (this.scan < this.graph.nodes.length && now() < deadline) {
        const n = this.graph.nodes[this.scan++], d = Math.hypot(n.x - this.officer.x, n.y - this.officer.y, n.z - this.officer.z);
        if (d < this.nearest) { this.nearest = d; this.from = n; }
      }
      if (this.scan < this.graph.nodes.length) return undefined;
      if (!this.from) return this.result = null;
      this.distances = new IncrementalWalkDistances(this.graph, this.from.id, 1000); this.scan = 0;
    }
    if (!this.distances.advance(deadline, now)) return undefined;
    while (this.scan < this.graph.nodes.length && now() < deadline) {
      const n = this.graph.nodes[this.scan++], distance = this.distances.distanceTo(n.id);
      const dx = n.x - this.camera.x, dz = n.z - this.camera.z;
      const length = Math.hypot(dx, dz) * Math.hypot(this.direction.x, this.direction.z);
      if (Math.hypot(n.x - this.player.x, n.z - this.player.z) < 40 || !Number.isFinite(distance) || distance >= this.bestDistance ||
          length === 0 || (dx * this.direction.x + dz * this.direction.z) / length >= Math.cos(50 * Math.PI / 180)) continue;
      this.best = n; this.bestDistance = distance;
    }
    if (this.scan < this.graph.nodes.length) return undefined;
    return this.result = this.best ? this.distances.routeTo(this.best.id) : null;
  }
}
