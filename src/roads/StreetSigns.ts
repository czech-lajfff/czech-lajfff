// Svislé dopravní značky a chodecké semafory (#213) odvozené ze silničního grafu po dlaždicích světa (signs.ts).
// Značky v okolí kamery se kreslí ve společné geometrii mobiliáře (StreetFurniture `addSource`, jeden draw call
// pro mobiliář, značky i označníky zastávek), která se přestaví po posunu kamery o 15 m.
// Sloupky mají kolizi (tenký čtverec v kolizní mřížce dlaždice).
import { onMalovankaSlab } from './ringPortals';
import type { GameCtx } from '../core/ctx';
import { footSegs, type MergeMesh, type MergeSource } from '../city/StreetFurniture';
import { NODE } from '../data/roadCodec.mjs';
import type { RoadGraph } from './RoadGraph';
import type { CrossingIndex } from './crossings';
import { DEDUP, onBridge, pedSignalHeight, placeSigns, POST_LEVEL, roadSignHeight, signFit, SIGN_KINDS, type SignKind, type SignPlace } from './signs';
import { signMeshes } from './signModels';

/** dosah vykreslení (m od kamery) */
export const SIGN_DRAW_M = 140;
/** do této vzdálenosti od středu přestavby plný model, dál hrubý */
export const SIGN_NEAR_M = 35;
/** o kolik nad zemí se zkouší dům (m): vysoká postava odsud dosáhne nad otvor podloubí */
const SIGN_REACH = 2.9;
const TILE = 500;
/** dlaždice se počítá po dílech PART × PART (125 m), jeden díl za snímek: celá dlaždice v jednom snímku měla
 *  se softwarovým WebGL špičky přes 30 ms */
const PART = 4;
const PART_M = TILE / PART;

/** značky dlaždice: [x, z, druh, h] po čtveřicích a výška paty */
interface TileSigns { a: Float32Array; y: Float32Array; crossingNodes: Map<number, number> }

/** bod pod domem, i v podloubí a v průjezdu (`Collision.inside` je v úrovni postavy považuje za volné, značka sahá výš) */
const underHouse = (ctx: GameCtx) => (x: number, z: number): boolean => ctx.collision.inside(x, z, ctx.terrain.heightAt(x, z) + SIGN_REACH, 120);

export class StreetSigns implements MergeSource {
  /** nové nebo odebrané díly od poslední přestavby společné geometrie */
  dirty = false;
  private tiles = new Map<string, TileSigns>();
  /** díly dlaždic čekající na výpočet (po jednom za snímek): „tx,tz/díl“ */
  private queue: string[] = [];
  private graph: RoadGraph | null = null;
  private crossings: CrossingIndex | null = null;
  private signalNodes = new Set<number>();
  readonly stats = { tiles: 0, total: 0, drawn: 0, tris: 0, byKind: {} as Record<string, number> };

  constructor(private ctx: GameCtx) {
    ctx.world.onTileLoaded.push((t) => { if (this.graph) this.enqueue(t.key); });
    ctx.world.onTileUnloaded.push((t) => this.removeTile(t.key));
  }

  /** silniční graf je načtený: značky pro už načtené dlaždice (po jedné za snímek) */
  setGraph(g: RoadGraph, crossings: CrossingIndex, signalNodes: Iterable<number>): void {
    this.graph = g;
    this.crossings = crossings;
    for (const n of signalNodes) this.signalNodes.add(n);
    const F = g.d.nodes.flags;
    for (let n = 0; n < F.length; n++) if (F[n] & NODE.SIGNAL) this.signalNodes.add(n);
    for (const k of this.ctx.world.tiles.keys()) this.enqueue(k);
  }

  private enqueue(key: string): void {
    for (let i = 0; i < PART * PART; i++) this.queue.push(`${key}/${i}`);
  }

  /** značky jedné dlaždice z grafu (uzly a přechody uvnitř dlaždice), nebo jen jejího dílu `part` */
  signsOfTile(key: string, part = -1): SignPlace[] {
    const g = this.graph, idx = this.crossings;
    if (!g || !idx) return [];
    const [tx, tz] = key.split(',').map(Number);
    let x0 = tx * TILE, z0 = tz * TILE, size = TILE;
    if (part >= 0) { x0 += (part % PART) * PART_M; z0 += Math.floor(part / PART) * PART_M; size = PART_M; }
    const d = g.d, nodes = new Set<number>();
    for (const e of g.edgesNear(x0 + size / 2, z0 + size / 2, size * 0.71)) {
      for (const n of [d.edges.a[e], d.edges.b[e]]) {
        const x = d.nodes.x[n], z = d.nodes.z[n];
        if (x >= x0 && x < x0 + size && z >= z0 && z < z0 + size) nodes.add(n);
      }
    }
    idx.ensureTile(key);
    const xs = idx.near(x0 + size / 2, z0 + size / 2, size / 2).filter((c) => c.tile === key && c.x >= x0 && c.x < x0 + size && c.z >= z0 && c.z < z0 + size);
    const col = this.ctx.collision;
    const fit = signFit(g, this.ctx.world.tramClear, underHouse(this.ctx), col);
    return placeSigns(g, nodes, xs, (n) => this.signalNodes.has(n), fit, (s) => {
      const portal = this.ctx.terrain.isPortalCut(s.x, s.z);
      const base = onMalovankaSlab(s.x, s.z) ? col.groundAt(s.x, s.z, Infinity).y : col.standAt(s.x, s.z);
      if (!s.road) return portal ? null : base;
      // Přechod může ležet na společném předmostí, které v OSM nemá tag bridge.
      const ground = s.crossing && !onBridge(d, s.road.edge) && !d.tunnels?.has(s.road.edge)
        ? pedSignalHeight(d, s.crossing, s, col, base) : base;
      return roadSignHeight(d, s.road, s, col, ground, portal);
    });
  }

  /** už existuje stejná značka blíž než DEDUP v sousedním načteném dílu (přes hranici 125 m nebo 500 m)? */
  private dupInNeighbors(key: string, p: number, kindIdx: number, x: number, z: number, y: number): boolean {
    const [tx, tz] = key.split(',').map(Number);
    const gx = tx * PART + (p % PART), gz = tz * PART + Math.floor(p / PART);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = gx + dx, nz = gz + dz;
      const ntx = Math.floor(nx / PART), ntz = Math.floor(nz / PART);
      const np = (nz - ntz * PART) * PART + (nx - ntx * PART);
      const t = this.tiles.get(`${ntx},${ntz}/${np}`);
      if (!t) continue;
      const a = t.a;
      for (let j = 0; j < a.length; j += 4) {
        if (a[j + 2] === kindIdx && Math.abs(t.y[j >> 2] - y) < POST_LEVEL && Math.hypot(a[j] - x, a[j + 1] - z) < DEDUP) return true;
      }
    }
    return false;
  }

  /** spočítá díl „tx,tz/díl“ (dlaždice musí být pořád načtená) */
  private addPart(id: string): void {
    const [key, p] = id.split('/');
    if (this.tiles.has(id) || !this.ctx.world.tiles.has(key)) return;
    const list = this.signsOfTile(key, +p);
    const col = this.ctx.collision;
    const a = new Float32Array(list.length * 4), y = new Float32Array(list.length);
    const crossingNodes = new Map<number, number>();
    const segs = [];
    let k = 0;
    for (const s of list) {
      const gy = s.y ?? col.standAt(s.x, s.z);
      const kindIdx = SIGN_KINDS.indexOf(s.kind);
      if (this.dupInNeighbors(key, +p, kindIdx, s.x, s.z, gy)) continue;
      a.set([s.x, s.z, kindIdx, s.h], k * 4);
      y[k] = gy;
      if (s.kind === 'pedSignal' && s.crossing) crossingNodes.set(k, s.crossing.node);
      segs.push(...footSegs(s.x, s.z, s.h, 0.05, 0.05, gy - 0.3, gy + 2.8));
      this.stats.byKind[s.kind] = (this.stats.byKind[s.kind] ?? 0) + 1;
      k++;
    }
    this.tiles.set(id, { a: a.subarray(0, k * 4), y: y.subarray(0, k), crossingNodes });
    if (segs.length) col.addSegs(`signs:${id}`, segs);
    this.stats.tiles = this.tiles.size;
    this.stats.total += k;
    // přestavba společné geometrie jen u dílu v dosahu kamery (díly se počítají po jednom za snímek)
    const cam = this.ctx.camera.position;
    for (let j = 0; j < k * 4 && !this.dirty; j += 4) if (Math.hypot(a[j] - cam.x, a[j + 1] - cam.z) < SIGN_DRAW_M + 20) this.dirty = true;
  }

  private removeTile(key: string): void {
    const pre = `${key}/`;
    this.queue = this.queue.filter((q) => !q.startsWith(pre));
    for (let i = 0; i < PART * PART; i++) {
      const id = pre + i, t = this.tiles.get(id);
      if (!t) continue;
      this.tiles.delete(id);
      this.ctx.collision.removeTile(`signs:${id}`);
      for (let j = 0; j < t.a.length; j += 4) this.stats.byKind[SIGN_KINDS[t.a[j + 2]]]--;
      this.stats.total -= t.a.length / 4;
      this.dirty = true;
    }
    this.stats.tiles = this.tiles.size;
  }

  /** výpočet značek: jeden díl dlaždice za snímek */
  update(): void {
    // výpočet značek: jeden díl dlaždice za snímek (desetiny ms), nejdřív ten nejbližší kameře
    if (this.queue.length) {
      const cam = this.ctx.camera.position;
      let bi = 0, bd = Infinity;
      this.queue.forEach((id, i) => {
        const [key, p] = id.split('/'), [tx, tz] = key.split(',').map(Number), q = +p;
        const dd = Math.hypot(tx * TILE + ((q % PART) + 0.5) * PART_M - cam.x, tz * TILE + (Math.floor(q / PART) + 0.5) * PART_M - cam.z);
        if (dd < bd) { bd = dd; bi = i; }
      });
      this.addPart(this.queue.splice(bi, 1)[0]);
    }
  }

  /** značky do SIGN_DRAW_M (+ rezerva) kolem (cx, cz) do společné geometrie, blíž než SIGN_NEAR_M plný model */
  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void {
    const near = signMeshes(0), far = signMeshes(1), N2 = SIGN_NEAR_M * SIGN_NEAR_M, R = SIGN_DRAW_M + margin;
    let drawn = 0, verts = 0;
    for (const t of this.tiles.values()) {
      const a = t.a;
      for (let i = 0; i < a.length; i += 4) {
        const dx = a[i] - cx, dz = a[i + 1] - cz, d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        const m = (d2 < N2 ? near : far)[a[i + 2]];
        add(m, a[i], t.y[i >> 2], a[i + 1], a[i + 3]);
        drawn++; verts += m.verts;
      }
    }
    this.stats.drawn = drawn;
    this.stats.tris = verts / 3;
  }

  /** značky do r metrů od bodu (testy) */
  near(x: number, z: number, r: number): { kind: SignKind; x: number; z: number; h: number; y: number; node?: number }[] {
    const out: ReturnType<StreetSigns['near']> = [];
    for (const t of this.tiles.values()) {
      for (let i = 0; i < t.a.length; i += 4) {
        if (Math.hypot(t.a[i] - x, t.a[i + 1] - z) > r) continue;
        out.push({ kind: SIGN_KINDS[t.a[i + 2]], x: t.a[i], z: t.a[i + 1], h: t.a[i + 3], y: t.y[i >> 2], node: t.crossingNodes.get(i >> 2) });
      }
    }
    return out;
  }
}
