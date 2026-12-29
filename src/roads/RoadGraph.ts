// Silniční graf za běhu (bez three.js): sousednost, prostorový index hran, přichycení bodu k síti a A*.
// Data z public/data/roads.bin (tools/build-roads.mjs, kodek src/data/roadCodec.mjs).
import { kerbToKerb } from '../data/parizskaParking.mjs';
import { EDGE, ROAD_CLASSES, type RoadGraphData } from '../data/roadCodec.mjs';
import { palackehoWalkPath } from '../world/palackehoWalks';
import { cechApproaches } from '../world/historicBridgeLayout';
import { underpasses } from '../world/shortUnderpasses';

export type TravelMode = 'car' | 'bike' | 'foot';

/** bod na hraně: s = vzdálenost od uzlu a podél tvaru */
export interface EdgePos { edge: number; s: number; x: number; z: number; dist: number }

/** krok trasy: hrana projetá ve směru forward (a → b) od s0 do s1 (vzdálenosti od uzlu a) */
export interface RouteStep { edge: number; forward: boolean; s0: number; s1: number }

export interface Route {
  mode: TravelMode;
  steps: RouteStep[];
  /** Jen podzemní úseky: klíč je index počátečního bodu úseku polyline. */
  underground?: Map<number, { tube:number; edge:number; s0:number; s1:number }>;
  /** polyline trasy [x, z, …] */
  points: number[];
  /** kumulativní délka v bodech trasy */
  cum: number[];
  length: number;
  /** odhad doby jízdy v sekundách */
  time: number;
}

const CELL = 50;
const CLS = Object.fromEntries(ROAD_CLASSES.map((c, i) => [c, i])) as Record<string, number>;
const MINOR = new Set([CLS.service_minor, CLS.service, CLS.living_street]);
/** podjezdy, kde se spodní cesta v půdorysu kříží s mostovkou; jinde výška přichycení nemění */
const LOWER_WAYS = new Set<number>([28159126, 1215035747, ...underpasses.flatMap((p) => [p.id, p.a[0], p.b[0]])]);
const CROSS_R = 6;
const DECK_CLEAR = 4.2;
function wayOfEdge(d: RoadGraphData, edge: number) { return d.ways.id[d.edges.way[edge]]; }
function elevatedEdge(d: RoadGraphData, edge: number) {
  return !!(d.edges.flags[edge] & EDGE.BRIDGE) || cechApproaches.has(wayOfEdge(d, edge));
}
function underpassAt(x: number, z: number) {
  for (const pass of underpasses) {
    const ax = pass.a[1], az = pass.a[2], bx = pass.b[1], bz = pass.b[2], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= (pass.halfWidth ?? 5) + 1) return { pass, y: pass.a[3] + (pass.b[3] - pass.a[3]) * t };
  }
  return null;
}
const BIKE_FAST = new Set([CLS.cycleway]);
const BIKE_SLOW = new Set([CLS.path, CLS.track, CLS.footway, CLS.pedestrian, CLS.square, CLS.bridleway, CLS.crossing]);
const BIKE_AVOID = new Set([CLS.primary, CLS.primary_link, CLS.trunk, CLS.trunk_link]);

/** rychlost chůze a jízdy na kole (m/s) pro odhad času */
export const WALK_SPEED = 1.4;
export const BIKE_SPEED = 5.5;
/** průměrná ztráta na semaforu pro odhad času autem (s) */
export const SIGNAL_PENALTY = 12;

class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];
  get size(): number { return this.ids.length; }
  push(id: number, key: number): void {
    const ids = this.ids, keys = this.keys;
    let i = ids.length;
    ids.push(id); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p];
      i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop(): number {
    const ids = this.ids, keys = this.keys;
    const top = ids[0];
    const lastId = ids.pop()!, lastKey = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= lastKey) break;
        ids[i] = ids[c]; keys[i] = keys[c];
        i = c;
      }
      ids[i] = lastId; keys[i] = lastKey;
    }
    return top;
  }
}

/**
 * Index grafu: CSR sousednost, statistiky uzlů a mřížka úseků hran (CSR po buňkách CELL m). Jen typová pole,
 * aby ho worker silnic mohl postavit mimo hlavní vlákno a předat bez kopírování (#89).
 */
export interface GraphIndex {
  adjStart: Uint32Array;
  adjEdge: Uint32Array;
  carDegree: Uint8Array;
  nodeWidth: Float32Array;
  maxCarSpeed: number;
  /** počátek a rozměry mřížky (buňka (i, j) = j * gnx + i) */
  gx0: number;
  gz0: number;
  gnx: number;
  gnz: number;
  /** hrany buňky k: cellEdge[cellStart[k] … cellStart[k+1]) vzestupně */
  cellStart: Uint32Array;
  cellEdge: Uint32Array;
}

/** postaví index grafu (čistá funkce bez stavu) */
export function buildGraphIndex(d: RoadGraphData): GraphIndex {
  const N = d.nodes.x.length, E = d.edges.a.length;
  const deg = new Uint32Array(N + 1);
  for (let e = 0; e < E; e++) { deg[d.edges.a[e]]++; if (d.edges.b[e] !== d.edges.a[e]) deg[d.edges.b[e]]++; }
  const adjStart = new Uint32Array(N + 1);
  for (let n = 0; n < N; n++) adjStart[n + 1] = adjStart[n] + deg[n];
  const adjEdge = new Uint32Array(adjStart[N]);
  const fill = adjStart.slice(0, N);
  const carDegree = new Uint8Array(N);
  const nodeWidth = new Float32Array(N);
  let maxSpeed = 30;
  for (let e = 0; e < E; e++) {
    const a = d.edges.a[e], b = d.edges.b[e];
    adjEdge[fill[a]++] = e;
    if (b !== a) adjEdge[fill[b]++] = e;
    const w = kerbToKerb(d.ways.id[d.edges.way[e]], d.ways.w[d.edges.way[e]]);
    if (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) {
      carDegree[a] = Math.min(255, carDegree[a] + 1);
      carDegree[b] = Math.min(255, carDegree[b] + 1);
      nodeWidth[a] = Math.max(nodeWidth[a], w);
      nodeWidth[b] = Math.max(nodeWidth[b], w);
      maxSpeed = Math.max(maxSpeed, d.ways.speed[d.edges.way[e]]);
    }
  }
  // prostorový index úseků hran
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let n = 0; n < N; n++) {
    const x = d.nodes.x[n], z = d.nodes.z[n];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (!N) { x0 = z0 = 0; x1 = z1 = 1; }
  const gx0 = x0 - CELL, gz0 = z0 - CELL;
  const gnx = Math.ceil((x1 - gx0) / CELL) + 2, gnz = Math.ceil((z1 - gz0) / CELL) + 2;
  // buňky každé hrany bez duplicit (pořadí hran vzestupně), pak třídění počítáním do CSR
  let pairs = new Uint32Array(Math.max(1024, E * 3));
  let np = 0;
  const edgePairs = new Uint32Array(E + 1);
  const seen: number[] = [];
  const X = d.nodes.x, Z = d.nodes.z, S = d.shape;
  for (let e = 0; e < E; e++) {
    seen.length = 0;
    edgePairs[e] = np;
    const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1], b = d.edges.b[e];
    let px = X[d.edges.a[e]], pz = Z[d.edges.a[e]];
    for (let k = k0; k <= k1; k++) {
      const x = k < k1 ? S[k * 2] : X[b], z = k < k1 ? S[k * 2 + 1] : Z[b];
      const i0 = Math.floor((Math.min(px, x) - gx0) / CELL), i1 = Math.floor((Math.max(px, x) - gx0) / CELL);
      const j0 = Math.floor((Math.min(pz, z) - gz0) / CELL), j1 = Math.floor((Math.max(pz, z) - gz0) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = j * gnx + i;
        if (seen.includes(c)) continue;
        seen.push(c);
        if (np === pairs.length) { const p2 = new Uint32Array(pairs.length * 2); p2.set(pairs); pairs = p2; }
        pairs[np++] = c;
      }
      px = x; pz = z;
    }
  }
  edgePairs[E] = np;
  const cells = gnx * gnz;
  const cellStart = new Uint32Array(cells + 1);
  for (let p = 0; p < np; p++) cellStart[pairs[p] + 1]++;
  for (let c = 0; c < cells; c++) cellStart[c + 1] += cellStart[c];
  const cellEdge = new Uint32Array(np);
  const cfill = cellStart.slice(0, cells);
  for (let e = 0; e < E; e++) for (let p = edgePairs[e]; p < edgePairs[e + 1]; p++) cellEdge[cfill[pairs[p]]++] = e;
  return { adjStart, adjEdge, carDegree, nodeWidth, maxCarSpeed: maxSpeed / 3.6, gx0, gz0, gnx, gnz, cellStart, cellEdge };
}

/** buffery indexu k předání z workeru (transfer) */
export function graphIndexBuffers(i: GraphIndex): ArrayBuffer[] {
  return [i.adjStart, i.adjEdge, i.carDegree, i.nodeWidth, i.cellStart, i.cellEdge].map((a) => a.buffer as ArrayBuffer);
}

export class RoadGraph {
  readonly nodeCount: number;
  readonly edgeCount: number;
  /** CSR sousednost: pro uzel n jsou hrany adjEdge[adjStart[n] … adjStart[n+1]) */
  readonly adjStart: Uint32Array;
  readonly adjEdge: Uint32Array;
  /** počet hran pro auta u uzlu (křižovatka ≥ 3) */
  readonly carDegree: Uint8Array;
  /** šířka nejširší silnice u uzlu (poloměr křižovatky = polovina) */
  readonly nodeWidth: Float32Array;
  private gx0: number; private gz0: number; private gnx: number; private gnz: number;
  private cellStart: Uint32Array; private cellEdge: Uint32Array;
  private comp: Partial<Record<TravelMode, Uint8Array>> = {};
  // A* potřebuje pracovní pole až při první žádosti o trasu.
  private search?: { stamp: Uint16Array; score: Float64Array; edge: Int32Array };
  private curStamp = 0;
  readonly maxCarSpeed: number;

  /** index = předpočítaný index (z workeru silnic), jinak se postaví zde */
  constructor(readonly d: RoadGraphData, index: GraphIndex = buildGraphIndex(d)) {
    const N = d.nodes.x.length, E = d.edges.a.length;
    this.nodeCount = N; this.edgeCount = E;
    ({ adjStart: this.adjStart, adjEdge: this.adjEdge, carDegree: this.carDegree, nodeWidth: this.nodeWidth, maxCarSpeed: this.maxCarSpeed } = index);
    ({ gx0: this.gx0, gz0: this.gz0, gnx: this.gnx, gnz: this.gnz, cellStart: this.cellStart, cellEdge: this.cellEdge } = index);
    this.edgeSeen = new Uint32Array(E);
  }

  // ---------- geometrie hran ----------
  /** projde úseky hrany od a do b: fn(ax, az, bx, bz, sStart) */
  forEachSeg(e: number, fn: (ax: number, az: number, bx: number, bz: number, s: number) => void): void {
    const d = this.d;
    let px = d.nodes.x[d.edges.a[e]], pz = d.nodes.z[d.edges.a[e]];
    let s = 0;
    for (let k = d.edges.shapeStart[e]; k < d.edges.shapeStart[e + 1]; k++) {
      const x = d.shape[k * 2], z = d.shape[k * 2 + 1];
      fn(px, pz, x, z, s);
      s += Math.hypot(x - px, z - pz);
      px = x; pz = z;
    }
    const b = d.edges.b[e];
    fn(px, pz, d.nodes.x[b], d.nodes.z[b], s);
  }

  /** body hrany [x, z, …] od a do b */
  edgePoints(e: number): number[] {
    const d = this.d;
    const out = [d.nodes.x[d.edges.a[e]], d.nodes.z[d.edges.a[e]]];
    for (let k = d.edges.shapeStart[e]; k < d.edges.shapeStart[e + 1]; k++) out.push(d.shape[k * 2], d.shape[k * 2 + 1]);
    out.push(d.nodes.x[d.edges.b[e]], d.nodes.z[d.edges.b[e]]);
    return out;
  }

  /** bod a směr (úhel atan2(dx, dz)) na hraně ve vzdálenosti s od uzlu a */
  pointAt(e: number, s: number, out: { x: number; z: number; h: number } = { x: 0, z: 0, h: 0 }): { x: number; z: number; h: number } {
    let done = false;
    let lastH = 0;
    this.forEachSeg(e, (ax, az, bx, bz, s0) => {
      if (done) return;
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) return;
      lastH = Math.atan2(bx - ax, bz - az);
      if (s <= s0 + l) {
        const t = Math.max(0, Math.min(1, (s - s0) / l));
        out.x = ax + (bx - ax) * t; out.z = az + (bz - az) * t; out.h = lastH;
        done = true;
      }
    });
    if (!done) {
      // za koncem hrany (zaokrouhlení délky): uzel b
      const b = this.d.edges.b[e];
      out.x = this.d.nodes.x[b]; out.z = this.d.nodes.z[b]; out.h = lastH;
    }
    return out;
  }

  wayOf(e: number): number { return this.d.edges.way[e]; }
  className(e: number): string { return ROAD_CLASSES[this.d.ways.cls[this.d.edges.way[e]]]; }
  nameOf(e: number): string | undefined { const n = this.d.ways.name[this.d.edges.way[e]]; return n >= 0 ? this.d.names[n] : undefined; }

  // ---------- průchodnost ----------
  /** lze hranu projet daným směrem? */
  allowed(e: number, forward: boolean, mode: TravelMode): boolean {
    const f = this.d.edges.flags[e];
    if (mode === 'foot') return (f & EDGE.FOOT) !== 0;
    if (mode === 'bike') return (f & (forward ? EDGE.BIKE_F : EDGE.BIKE_B)) !== 0;
    return (f & (forward ? EDGE.CAR_F : EDGE.CAR_B)) !== 0;
  }
  private usable(e: number, mode: TravelMode): boolean { return this.allowed(e, true, mode) || this.allowed(e, false, mode); }

  /** cena průjezdu části hrany (s) a odhad času */
  cost(e: number, forward: boolean, len: number, mode: TravelMode, toNode = true): number {
    const d = this.d, w = d.edges.way[e], cls = d.ways.cls[w];
    if (mode === 'foot') return (len / WALK_SPEED) * (cls === CLS.steps ? 1.6 : 1);
    if (mode === 'bike') {
      const v = BIKE_FAST.has(cls) ? BIKE_SPEED * 1.1 : BIKE_SLOW.has(cls) ? BIKE_SPEED * 0.75 : BIKE_SPEED;
      return (len / v) * (BIKE_AVOID.has(cls) ? 1.25 : 1) * (d.ways.surf[w] === 4 ? 1.2 : 1);
    }
    const v = Math.max(3, d.ways.speed[w] / 3.6) * 0.85;
    let c = (len / v) * (MINOR.has(cls) ? 1.6 : 1);
    if (toNode && d.edges.flags[e] & (forward ? EDGE.SIG_B : EDGE.SIG_A)) c += SIGNAL_PENALTY;
    return c;
  }

  /** komponenty souvislosti pro daný režim (přichycení jen k velké síti) */
  private components(mode: TravelMode) {
    const cached = this.comp[mode];
    if (cached) return cached;
    // Pro přichycení rozhoduje jen mez min(200, největší komponenta).
    // Po průchodu si necháme jediný bajt na uzel místo id a tabulky velikostí.
    const N = this.nodeCount, sizes = new Uint8Array(N);
    const queue: number[] = [];
    let limit = 0;
    for (let n = 0; n < N; n++) {
      if (sizes[n]) continue;
      let has = false;
      for (let k = this.adjStart[n]; k < this.adjStart[n + 1]; k++) if (this.usable(this.adjEdge[k], mode)) { has = true; break; }
      if (!has) continue;
      queue.length = 0;
      sizes[n] = 1; queue.push(n);
      for (let i = 0; i < queue.length; i++) {
        const u = queue[i];
        for (let k = this.adjStart[u]; k < this.adjStart[u + 1]; k++) {
          const e = this.adjEdge[k];
          if (!this.usable(e, mode)) continue;
          const v = this.d.edges.a[e] === u ? this.d.edges.b[e] : this.d.edges.a[e];
          if (!sizes[v]) { sizes[v] = 1; queue.push(v); }
        }
      }
      const size = Math.min(200, queue.length);
      limit = Math.max(limit, size);
      for (const u of queue) sizes[u] = size;
    }
    for (let n = 0; n < N; n++) if (sizes[n] < limit) sizes[n] = 0;
    return this.comp[mode] = sizes;
  }

  // ---------- přichycení ----------
  /** nejbližší bod sítě pro režim (jen hrany velké souvislé sítě), max. vzdálenost maxDist */
  nearest(x: number, z: number, mode: TravelMode | null, maxDist = 300, filter?: (e: number) => boolean, tube?: number, y?: number): EdgePos | null {
    const plain = this.nearestPlain(x, z, mode, maxDist, filter, tube);
    if (!plain || y === undefined || !Number.isFinite(y) || filter) return plain;
    const cross = underpassAt(x, z);
    if (!cross) return plain;
    const lower = this.nearestPlain(x, z, mode, Math.min(maxDist, CROSS_R), (e) => LOWER_WAYS.has(wayOfEdge(this.d, e)), tube);
    const high = this.nearestPlain(x, z, mode, Math.min(maxDist, CROSS_R), (e) => elevatedEdge(this.d, e), tube);
    if (!lower || !high) return plain;
    const deck = cross.y + DECK_CLEAR;
    return Math.abs(y - cross.y) <= Math.abs(y - deck) ? lower : high;
  }

  private nearestPlain(x: number, z: number, mode: TravelMode | null, maxDist: number, filter?: (e: number) => boolean, tube?: number): EdgePos | null {
    const comp = mode ? this.components(mode) : null;
    let best: EdgePos | null = null;
    const seen = new Set<number>();
    for (let r = 0; r <= Math.ceil(maxDist / CELL); r++) {
      const ci = Math.floor((x - this.gx0) / CELL), cj = Math.floor((z - this.gz0) / CELL);
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        // U krátkých dotazů (např. stání u obrubníku) většina sousedních buněk
        // leží celá mimo dosah. Pořadí kandidátů v dosahu se nemění.
        if (r) {
          const limit = (best as EdgePos | null)?.dist ?? maxDist;
          const dx = x - this.gx0 - i * CELL, dz = z - this.gz0 - j * CELL;
          if (dx < -limit || dx > CELL + limit || dz < -limit || dz > CELL + limit) continue;
        }
        if (i < 0 || j < 0 || i >= this.gnx || j >= this.gnz) continue;
        const cell = j * this.gnx + i;
        for (let p = this.cellStart[cell]; p < this.cellStart[cell + 1]; p++) {
          const e = this.cellEdge[p];
          if (seen.has(e)) continue;
          seen.add(e);
          if (this.d.tunnels?.get(e)?.tube !== tube) continue;
          if (mode && !this.usable(e, mode)) continue;
          if (comp && !comp[this.d.edges.a[e]]) continue;
          if (filter && !filter(e)) continue;
          this.forEachSeg(e, (ax, az, bx, bz, s0) => {
            const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
            const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
            const px = ax + dx * t, pz = az + dz * t;
            const dd = Math.hypot(x - px, z - pz);
            if (dd <= maxDist && (!best || dd < best.dist)) best = { edge: e, s: s0 + Math.sqrt(l2) * t, x: px, z: pz, dist: dd };
          });
        }
      }
      // nalezený bod je jistě nejbližší, když je blíž než nezkontrolovaný prstenec
      if (best && (best as EdgePos).dist < r * CELL) break;
    }
    return best;
  }

  /** hrany s úsekem v okruhu r (přes buňky indexu, bez duplicit) */
  edgesNear(x: number, z: number, r: number, filter?: (e: number) => boolean, out: number[] = []): number[] {
    out.length = 0;
    const stamp = ++this.nearStamp;
    const seen = this.edgeSeen;
    const i0 = Math.floor((x - r - this.gx0) / CELL), i1 = Math.floor((x + r - this.gx0) / CELL);
    const j0 = Math.floor((z - r - this.gz0) / CELL), j1 = Math.floor((z + r - this.gz0) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (i < 0 || j < 0 || i >= this.gnx || j >= this.gnz) continue;
      const k = j * this.gnx + i;
      for (let p = this.cellStart[k]; p < this.cellStart[k + 1]; p++) {
        const e = this.cellEdge[p];
        if (seen[e] === stamp) continue;
        seen[e] = stamp;
        if (!filter || filter(e)) out.push(e);
      }
    }
    return out;
  }
  private nearStamp = 0;
  private edgeSeen = new Uint32Array(0);

  // ---------- A* ----------
  /**
   * Nejkratší (nejrychlejší) trasa mezi body sítě. Start a cíl jsou body na hranách (nearest()).
   * edgeFilter may further restrict walkable classes without changing ordinary navigation. Returns null when no
   * route exists; maxExpand bounds work on long searches.
   */
  route(from: EdgePos, to: EdgePos, mode: TravelMode, maxExpand = 400000, edgeFilter?: (edge: number) => boolean): Route | null {
    const d = this.d;
    const canTravel = (edge: number, forward: boolean) => this.allowed(edge, forward, mode) && (!edgeFilter || edgeFilter(edge));
    const vmax = mode === 'car' ? this.maxCarSpeed : mode === 'bike' ? BIKE_SPEED * 1.1 : WALK_SPEED;
    const tx = to.x, tz = to.z;
    const h = (n: number) => Math.hypot(d.nodes.x[n] - tx, d.nodes.z[n] - tz) / vmax;
    // Dolních 14 bitů rozlišuje hledání, horní dva směr příjezdu a uzavřený uzel.
    const MASK = 0x3fff, FORWARD = 0x4000, CLOSED = 0x8000;
    const N = this.nodeCount;
    const { score: g, stamp: st, edge: pe } = this.search ??= {
      score: new Float64Array(N), stamp: new Uint16Array(N), edge: new Int32Array(N),
    };
    if (this.curStamp === MASK) { st.fill(0); this.curStamp = 0; }
    const stamp = ++this.curStamp;
    const set = (n: number, v: number, e: number, fwd: boolean) => {
      // I případné zlepšení ceny už uzavřeného uzlu zachová jeho stav.
      const closed = (st[n] & MASK) === stamp ? st[n] & CLOSED : 0;
      st[n] = stamp | closed | (fwd ? FORWARD : 0); g[n] = v; pe[n] = e;
    };
    const gOf = (n: number) => ((st[n] & MASK) === stamp ? g[n] : Infinity);
    const heap = new MinHeap();
    const fe = from.edge, te = to.edge;
    const flen = d.edges.len[fe], tlen = d.edges.len[te];
    // přímá cesta po stejné hraně
    let direct = Infinity, directFwd = true;
    if (fe === te) {
      const fwd = to.s >= from.s;
      if (canTravel(fe, fwd)) { direct = this.cost(fe, fwd, Math.abs(to.s - from.s), mode, false); directFwd = fwd; }
    }
    // ze startu k oběma koncům hrany
    if (canTravel(fe, true)) { const n = d.edges.b[fe], c = this.cost(fe, true, flen - from.s, mode); if (c < gOf(n)) { set(n, c, fe, true); heap.push(n, c + h(n)); } }
    if (canTravel(fe, false)) { const n = d.edges.a[fe], c = this.cost(fe, false, from.s, mode); if (c < gOf(n)) { set(n, c, fe, false); heap.push(n, c + h(n)); } }
    // cíl: z konců cílové hrany
    const ta = d.edges.a[te], tb = d.edges.b[te];
    const toT = (n: number): [number, boolean] | null => {
      // z a do bodu → směr dopředu, z b → dozadu
      if (n === ta && canTravel(te, true)) return [this.cost(te, true, to.s, mode, false), true];
      if (n === tb && canTravel(te, false)) return [this.cost(te, false, tlen - to.s, mode, false), false];
      return null;
    };
    let bestT = direct;
    let tPrev = -1, tFwd = directFwd;
    let expanded = 0;
    while (heap.size) {
      const u = heap.pop();
      if (st[u] & CLOSED) continue;
      st[u] |= CLOSED;
      const gu = gOf(u);
      if (gu + h(u) >= bestT) break;
      if (++expanded > maxExpand) break;
      if (u === ta || u === tb) {
        const r = toT(u);
        if (r && gu + r[0] < bestT) { bestT = gu + r[0]; tPrev = u; tFwd = r[1]; }
      }
      for (let k = this.adjStart[u]; k < this.adjStart[u + 1]; k++) {
        const e = this.adjEdge[k];
        const fwd = d.edges.a[e] === u;
        const v = fwd ? d.edges.b[e] : d.edges.a[e];
        if (!canTravel(e, fwd)) continue;
        const c = gu + this.cost(e, fwd, d.edges.len[e], mode);
        if (c < gOf(v)) { set(v, c, e, fwd); heap.push(v, c + h(v)); }
      }
    }
    if (bestT === Infinity) return null;
    // rekonstrukce
    const steps: RouteStep[] = [];
    if (tPrev < 0) steps.push({ edge: fe, forward: directFwd, s0: from.s, s1: to.s });
    else {
      steps.push({ edge: te, forward: tFwd, s0: tFwd ? 0 : tlen, s1: to.s });
      let n = tPrev;
      let guard = 0;
      for (;;) {
        const e = pe[n], fwd = (st[n] & FORWARD) !== 0;
        const len = d.edges.len[e];
        // uzel dosažený přímo ze startu (celý průjezd hranou startu by byl vždy dražší)
        if (e === fe) {
          steps.push({ edge: fe, forward: fwd, s0: from.s, s1: fwd ? len : 0 });
          break;
        }
        steps.push({ edge: e, forward: fwd, s0: fwd ? 0 : len, s1: fwd ? len : 0 });
        n = fwd ? d.edges.a[e] : d.edges.b[e];
        if (++guard > 1e6) return null;
      }
      steps.reverse();
    }
    return this.buildRoute(mode, steps, bestT);
  }

  /** složí polyline trasy z kroků */
  buildRoute(mode: TravelMode, steps: RouteStep[], time: number): Route {
    const pts: number[] = [];
    const underground: NonNullable<Route['underground']> = new Map();
    const push = (x: number, z: number) => {
      const n = pts.length;
      if (n && Math.abs(pts[n - 2] - x) < 0.05 && Math.abs(pts[n - 1] - z) < 0.05) return;
      pts.push(x, z);
    };
    const tmp = { x: 0, z: 0, h: 0 };
    for (const st of steps) {
      const e = st.edge;
      const lo = Math.min(st.s0, st.s1), hi = Math.max(st.s0, st.s1);
      const seg: number[] = [];
      this.pointAt(e, lo, tmp); seg.push(tmp.x, tmp.z);
      this.forEachSeg(e, (_ax, _az, bx, bz, s0) => {
        const l = Math.hypot(bx - _ax, bz - _az);
        if (s0 + l > lo + 0.01 && s0 + l < hi - 0.01) seg.push(bx, bz);
      });
      this.pointAt(e, hi, tmp); seg.push(tmp.x, tmp.z);
      const line = mode === 'foot' ? palackehoWalkPath(this.d.ways.id[this.wayOf(e)], seg) : seg;
      const first = Math.max(0, pts.length/2-1);
      if (st.forward) for (let i = 0; i < line.length; i += 2) push(line[i], line[i + 1]);
      else for (let i = line.length - 2; i >= 0; i -= 2) push(line[i], line[i + 1]);
      const span=this.d.tunnels?.get(e);
      if (span) {
        let station=st.s0;
        for(let i=first;i<pts.length/2-1;i++){
          const ds=Math.hypot(pts[2*i+2]-pts[2*i],pts[2*i+3]-pts[2*i+1]);
          const next=station+(st.forward?ds:-ds);
          underground.set(i,{tube:span.tube,edge:e,s0:station,s1:next}); station=next;
        }
      }
    }
    if (pts.length === 2) pts.push(pts[0] + 0.01, pts[1]);
    const cum = [0];
    for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
    return { ...(underground.size ? {underground} : {}), mode, steps, points: pts, cum, length: cum[cum.length - 1], time };
  }

  /**
   * trasa mezi dvěma body ve světě (přichycení k síti do maxSnap m); closed = uzavřené hrany, kterým se trasa vyhne
   * (kromě hrany startu a cíle a když jiná cesta není)
   */
  routeXZ(x0: number, z0: number, x1: number, z1: number, mode: TravelMode, maxSnap = 400, tube?:number, closed?: ReadonlySet<number>, y?: number): Route | null {
    const a = this.nearest(x0, z0, mode, maxSnap, undefined, tube, y) ?? (y === undefined ? null : this.nearest(x0, z0, mode, maxSnap, undefined, tube)), b = this.nearest(x1, z1, mode, maxSnap);
    if (!a || !b) return null;
    if (closed?.size) {
      const around = this.route(a, b, mode, undefined, (e) => !closed.has(e) || e === a.edge || e === b.edge);
      if (around) return around;
    }
    return this.route(a, b, mode);
  }
}
