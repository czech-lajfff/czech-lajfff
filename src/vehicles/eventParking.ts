import type { GameCtx } from '../core/ctx';
import { EDGE } from '../data/roadCodec.mjs';
import { outOfView } from '../people/wardrobe';
import type { RoadGraph } from '../roads/RoadGraph';
import { parkingKey } from './parkingObstacles';

export type Unseen = (x: number, y: number, z: number) => boolean;

/** Zákaz stání při pouliční akci. Sdílí původní místa s filtry lamp a obnovuje je po dlaždicích. */
export class EventParking {
  private graph: RoadGraph | null = null;
  private edges = new Set<number>();
  private pending = new Set<string>();
  private age = 0;
  private readonly hidden = new Map<string, Set<string>>();
  private readonly road = new Map<string, number>();

  constructor(private ctx: GameCtx, private refresh: (key: string) => void) {}

  set(graph: RoadGraph | null, edges: Set<number>): void {
    if (this.graph === graph && edges.size === this.edges.size && [...edges].every(e => this.edges.has(e))) return;
    if (graph !== this.graph || !edges.size || [...edges].some(e => !this.edges.has(e))) this.road.clear();
    else for (const [key, edge] of this.road) if (edge >= 0 && !edges.has(edge)) this.road.delete(key);
    this.graph = graph;
    this.edges = edges;
    this.pending = new Set(this.ctx.world.tiles.keys());
    this.age = 0;
  }

  blocked(x: number, z: number): boolean {
    return this.edgeAt(x, z) >= 0;
  }

  /** Hrana se zákazem stání. Provoz na ní se může uzavřít až později. */
  edgeAt(x: number, z: number): number {
    const graph = this.graph;
    if (!graph || !this.edges.size) return -1;
    const key = parkingKey(x, z);
    let edge = this.road.get(key);
    if (edge === undefined) {
      // U dělených vozovek může blíž ležet protisměr. Rozhoduje zásah do
      // uzavřeného pásu včetně parkovacího pruhu. Mosty a tunely jsou v jiné výšce.
      const hit = graph.nearest(x, z, null, 15, e => this.edges.has(e) && !(graph.d.edges.flags[e] & EDGE.BRIDGE));
      edge = hit && hit.dist <= graph.d.ways.w[graph.wayOf(hit.edge)] / 2 + 1.6 ? hit.edge : -1;
      this.road.set(key, edge);
    }
    return this.edges.has(edge) ? edge : -1;
  }

  excluded(key: string) { return this.hidden.get(key); }

  remove(key: string): void {
    this.hidden.delete(key);
    this.pending.delete(key);
  }

  /** Nová dlaždice ještě není vykreslená. Při změně za chodu vyčkáme na odvrácení kamery. */
  apply(key: string, unseen?: Unseen): void {
    this.pending.delete(key);
    if (!this.edges.size && !this.hidden.has(key)) return;
    const base = this.ctx.world.tiles.get(key)?.data.parkingBase;
    if (!base) return;
    const hidden = this.hidden.get(key) ?? new Set<string>();
    let changed = false;
    for (let i = 0; i < base.length; i += 3) {
      const x = base[i], z = base[i + 1], slot = parkingKey(x, z), blocked = this.blocked(x, z);
      if (hidden.has(slot) === blocked) continue;
      if (unseen && !unseen(x, this.ctx.terrain.heightAt(x, z), z)) { this.pending.add(key); continue; }
      if (blocked) hidden.add(slot); else hidden.delete(slot);
      changed = true;
    }
    if (!changed) return;
    if (hidden.size) this.hidden.set(key, hidden); else this.hidden.delete(key);
    if (unseen) this.refresh(key);
  }

  update(dt: number): Unseen | undefined {
    if ((!this.pending.size && !this.edges.size) || (this.age -= dt) > 0) return;
    this.age = 0.5;
    const unseen = outOfView(this.ctx.outdoors ? this.ctx.camera : null, 3.5);
    for (const key of [...this.pending]) this.apply(key, unseen);
    return this.edges.size ? unseen : undefined;
  }
}
