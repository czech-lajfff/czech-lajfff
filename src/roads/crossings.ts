// Index přechodů pro chodce ze silničního grafu (bez three.js): poloha, osa, šířka, hrany aut a řadič semaforu.
// Sdílí ho dopravní AI (auta dávají přednost) i chodci (Pedestrians: kdy a kudy přejít). Staví se po dlaždicích
// světa (ensureTile při načtení, unloadTile při odpojení), aby start po načtení grafu nezdržel snímek.
import { kerbToKerb } from '../data/parizskaParking.mjs';
import { EDGE, NODE, WAY, ROAD_CLASSES, type RoadGraphData } from '../data/roadCodec.mjs';
import type { SignalStop } from './signals';

/** poloviční šířka zóny přechodu podél silnice (zebra 3,2 m a rezerva) */
export const CROSS_ZONE = 2;
/** odstup chodníku od okraje vozovky (shodně s odsazením chodníků v Pedestrians) */
export const CURB_GAP = 1.1;
/** velikost dlaždice světa (klíč „tx,tz“ jako ve WorldStream) */
const TILE = 500;

/** chodec na přechodu: poloha a rychlost (m/s) */
export interface CrossingPed { x: number; z: number; vx: number; vz: number }

export interface Crossing {
  id: number;
  node: number;
  /** dlaždice světa, do které přechod patří */
  tile: string;
  x: number;
  z: number;
  /** jednotková osa přechodu napříč silnicí (od konce 0 ke konci 1) */
  ax: number;
  az: number;
  /** vzdálenost konců od středu po ose (konec = chodník) */
  half: number;
  /** poloviční šířka vozovky */
  hw: number;
  /** řadič semaforu (−1 = nesemaforový) a skupina fází aut na přecházené silnici */
  ctrl: number;
  group: 0 | 1;
  /** přecházené hrany aut */
  edges: number[];
  /** koleje v přecházené ulici */
  tram: boolean;
  /** přecházená silnice má provoz AI (jinak tam auta nejezdí) */
  ai: boolean;
  // ---- stav za běhu ----
  /** dlaždice je načtená (přechod je v indexu) */
  alive: boolean;
  /** chodci na přechodu (plní chodci každý snímek) */
  peds: CrossingPed[];
  /** chodci čekající u nesemaforového přechodu */
  waiting: number;
  /** blíží se auto, které před přechodem nezastaví (plní provoz každý snímek) */
  danger: boolean;
  /** nejdelší čekání auta před obsazeným přechodem (s) */
  carWait: number;
  /** do kdy (čas chodců, s) chodci nevstupují, aby projela fronta aut */
  holdUntil: number;
  /** razítka snímku pro nulování stavu (chodci / provoz) */
  pedStamp: number;
  carStamp: number;
}

/** přechod na hraně auta: s = vzdálenost středu přechodu od uzlu a, h = směr jízdy a → b v místě přechodu */
export interface CrossingRef { c: Crossing; s: number; h: number }

/** co index potřebuje ze silničního grafu (RoadGraph to splňuje) */
export interface CrossingGraph {
  d: RoadGraphData;
  /** CSR sousednost uzlů */
  adjStart: ArrayLike<number>;
  adjEdge: ArrayLike<number>;
}

const CELL = 64;
const gkey = (ix: number, iz: number) => (ix + 4096) * 8192 + (iz + 4096);
export const tileOf = (x: number, z: number) => `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;

/** jednotkový směr hrany od uzlu n dál po hraně (první úsek tvaru) */
function awayDir(d: RoadGraphData, e: number, n: number): { x: number; z: number } {
  const atA = d.edges.a[e] === n;
  const k0 = d.edges.shapeStart[e], k1 = d.edges.shapeStart[e + 1];
  const other = atA ? d.edges.b[e] : d.edges.a[e];
  let px = d.nodes.x[other], pz = d.nodes.z[other];
  if (k1 > k0) { const k = atA ? k0 : k1 - 1; px = d.shape[k * 2]; pz = d.shape[k * 2 + 1]; }
  const dx = px - d.nodes.x[n], dz = pz - d.nodes.z[n];
  const l = Math.hypot(dx, dz) || 1;
  return { x: dx / l, z: dz / l };
}

/** úhel mezi dvěma osami modulo π (0 … π/2) */
function axisDiff(a: number, b: number): number {
  let diff = Math.abs((((a - b) % Math.PI) + Math.PI) % Math.PI);
  if (diff > Math.PI / 2) diff = Math.PI - diff;
  return diff;
}

/** uzly přechodů po dlaždicích světa: dlaždice keys[i] má uzly nodes[start[i] … start[i+1]) vzestupně */
export interface CrossingTiles {
  keys: string[];
  start: Uint32Array;
  nodes: Uint32Array;
}

/**
 * Uzly přechodů (NODE.CROSSING) po dlaždicích. Seskupuje podle číselného klíče a řetězec „tx,tz“ tvoří až jednou
 * na dlaždici (~11 500 uzlů s tileOf trvalo ~10 ms); běží ve workeru silnic.
 */
export function crossingTiles(d: RoadGraphData): CrossingTiles {
  const byNum = new Map<number, number[]>();
  let total = 0;
  for (let n = 0; n < d.nodes.x.length; n++) {
    if (!(d.nodes.flags[n] & NODE.CROSSING)) continue;
    const k = gkey(Math.floor(d.nodes.x[n] / TILE), Math.floor(d.nodes.z[n] / TILE));
    let a = byNum.get(k);
    if (!a) { a = []; byNum.set(k, a); }
    a.push(n);
    total++;
  }
  const keys: string[] = [], start = new Uint32Array(byNum.size + 1), nodes = new Uint32Array(total);
  let o = 0;
  for (const [k, a] of byNum) {
    start[keys.length] = o;
    keys.push(`${Math.floor(k / 8192) - 4096},${(k % 8192) - 4096}`);
    nodes.set(a, o);
    o += a.length;
  }
  start[keys.length] = o;
  return { keys, start, nodes };
}

/** Konvexní obal bodů [x, z] (proti směru růstu úhlu, bez opakování prvního bodu). */
export function convexHull(points: readonly (readonly [number, number])[]): [number, number][] {
  const sorted = points.map((p): [number, number] => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const chain = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...chain(sorted), ...chain([...sorted].reverse())];
}

/** Leží bod uvnitř obalu dál než `margin` od jeho kraje? */
export function insideHull(x: number, z: number, hull: readonly (readonly [number, number])[], margin = 0): boolean {
  return hull.length > 2 && hull.every((a, i) => {
    const b = hull[(i + 1) % hull.length], ex = b[0] - a[0], ez = b[1] - a[1];
    return ex * (z - a[1]) - ez * (x - a[0]) > margin * Math.hypot(ex, ez);
  });
}

export class CrossingIndex {
  readonly byEdge = new Map<number, CrossingRef[]>();
  /** čítače snímků: stav přechodu (peds, waiting / danger, carWait) platí, jen když razítko odpovídá */
  pedFrame = 0;
  carFrame = 0;
  private grid = new Map<number, Crossing[]>();
  private nodesByTile = new Map<string, Uint32Array>();
  private active = new Map<string, Crossing[]>();
  /** postavené přechody podle uzlu (null = uzel není přechod přes silnici); přežijí odpojení dlaždice */
  private cache = new Map<number, Crossing | null>();
  private stopsByNode = new Map<number, SignalStop[]>();
  private stopGrid = new Map<number, SignalStop[]>();
  private nextId = 0;
  private junctions = new Map<string, [number, number][][]>();
  private readonly crossCls = ROAD_CLASSES.indexOf('crossing');

  /** tiles = uzly přechodů po dlaždicích předpočítané ve workeru silnic (#89), jinak se spočítají zde */
  constructor(private g: CrossingGraph, private carDegree: ArrayLike<number>, readonly stops: readonly SignalStop[], tiles?: CrossingTiles) {
    const d = g.d;
    const t = tiles ?? crossingTiles(d);
    for (let i = 0; i < t.keys.length; i++) this.nodesByTile.set(t.keys[i], t.nodes.subarray(t.start[i], t.start[i + 1]));
    for (const s of stops) {
      let a = this.stopsByNode.get(s.node);
      if (!a) { a = []; this.stopsByNode.set(s.node, a); }
      a.push(s);
      const k = gkey(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
      let b = this.stopGrid.get(k);
      if (!b) { b = []; this.stopGrid.set(k, b); }
      b.push(s);
    }
  }

  /** přechody načtených dlaždic */
  get list(): Crossing[] { return [...this.active.values()].flat(); }

  /** postaví (nebo z cache vrátí) a zařadí přechody dlaždice „tx,tz“ */
  ensureTile(key: string): void {
    if (this.active.has(key)) return;
    const out: Crossing[] = [];
    for (const n of this.nodesByTile.get(key) ?? []) {
      let c = this.cache.get(n);
      if (c === undefined) { c = this.buildAt(n, key); this.cache.set(n, c); }
      if (!c) continue;
      c.alive = true;
      out.push(c);
      const gk = gkey(Math.floor(c.x / CELL), Math.floor(c.z / CELL));
      let a = this.grid.get(gk);
      if (!a) { a = []; this.grid.set(gk, a); }
      a.push(c);
      for (const e of c.edges) this.addRef(e, c, n);
    }
    this.active.set(key, out);
  }

  /** odpojení dlaždice: přechody z indexu ven a stav za běhu vynulovat; vrací vyřazené */
  unloadTile(key: string): Crossing[] {
    const list = this.active.get(key);
    if (!list) return [];
    this.active.delete(key);
    const gone = new Set(list);
    for (const c of list) {
      c.alive = false; c.peds.length = 0; c.waiting = 0; c.danger = false; c.carWait = 0; c.holdUntil = 0;
      const gk = gkey(Math.floor(c.x / CELL), Math.floor(c.z / CELL));
      const a = this.grid.get(gk);
      if (a) { const kept = a.filter((x) => !gone.has(x)); if (kept.length) this.grid.set(gk, kept); else this.grid.delete(gk); }
      for (const e of c.edges) {
        const r = this.byEdge.get(e);
        if (!r) continue;
        const kept = r.filter((x) => !gone.has(x.c));
        if (kept.length) this.byEdge.set(e, kept); else this.byEdge.delete(e);
      }
    }
    return list;
  }

  private addRef(e: number, c: Crossing, n: number): void {
    const d = this.g.d;
    const atA = d.edges.a[e] === n;
    const v = awayDir(d, e, n);
    // směr jízdy a → b v místě přechodu: u uzlu a „od uzlu“, u uzlu b „k uzlu“
    const h = atA ? Math.atan2(v.x, v.z) : Math.atan2(-v.x, -v.z);
    let a = this.byEdge.get(e);
    if (!a) { a = []; this.byEdge.set(e, a); }
    a.push({ c, s: atA ? 0 : d.edges.len[e], h });
  }

  /** přechody se středem v obdélníku okolo bodu (x ± r, z ± r) */
  near(x: number, z: number, r: number, out: Crossing[] = []): Crossing[] {
    for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
      for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
        const a = this.grid.get(gkey(ix, iz));
        if (a) for (const c of a) if (Math.abs(c.x - x) <= r && Math.abs(c.z - z) <= r) out.push(c);
      }
    }
    return out;
  }

  /** Vnitřek světelné křižovatky: plocha mezi přechody jednoho řadiče. Chodník tam nevede, přejít jde jen po přechodu. */
  insideJunction(x: number, z: number): boolean {
    const tx = Math.floor(x / TILE), tz = Math.floor(z / TILE), key = `${tx},${tz}`;
    let hulls = this.junctions.get(key);
    if (!hulls) {
      // křižovatka smí ležet přes hranu dlaždice i u dlaždic, které ještě nejsou načtené
      const byCtrl = new Map<number, [number, number][]>();
      for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
        const tile = `${i},${j}`;
        for (const n of this.nodesByTile.get(tile) ?? []) {
          let c = this.cache.get(n);
          if (c === undefined) { c = this.buildAt(n, tile); this.cache.set(n, c); }
          if (!c || c.ctrl < 0) continue;
          const list = byCtrl.get(c.ctrl);
          if (list) list.push([c.x, c.z]); else byCtrl.set(c.ctrl, [[c.x, c.z]]);
        }
      }
      hulls = [...byCtrl.values()].map(convexHull).filter((h) => h.length > 2);
      this.junctions.set(key, hulls);
    }
    return hulls.some((h) => insideHull(x, z, h, 0.5));
  }

  /** konec přechodu k = 0 / 1 (bod na chodníku) */
  end(c: Crossing, k: 0 | 1, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const sg = k === 0 ? -1 : 1;
    out.x = c.x + c.ax * c.half * sg; out.z = c.z + c.az * c.half * sg;
    return out;
  }

  /**
   * Přechod v uzlu NODE.CROSSING na hranách aut. S cestou přechodu (footway=crossing) je osa z ní, bez ní kolmo
   * na silnici (shodně se zebrami v roadGeometry.ts). Řadič: stopčára přijíždějící k uzlu přechodu, u SIGNAL_CROSSING
   * bez stopčáry nejbližší řadič do 45 m, jinak nesemaforový. V křižovatce (≥ 3 silnice) jen s cestou přechodu
   * a pro hrany napříč její osou.
   */
  private buildAt(n: number, tile: string): Crossing | null {
    const { d, adjStart, adjEdge } = this.g;
    const car: number[] = [], cw: number[] = [];
    for (let k = adjStart[n]; k < adjStart[n + 1]; k++) {
      const e = adjEdge[k];
      if (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B) && d.edges.a[e] !== d.edges.b[e]) car.push(e);
      if (d.ways.cls[d.edges.way[e]] === this.crossCls) cw.push(e);
    }
    if (!car.length) return null;
    const x = d.nodes.x[n], z = d.nodes.z[n];
    // osa z cesty přechodu: od vzdáleného konce jedné hrany ke druhé
    let ax = 0, az = 0;
    if (cw.length) {
      const far = cw.slice(0, 2).map((e) => { const o = d.edges.a[e] === n ? d.edges.b[e] : d.edges.a[e]; return { x: d.nodes.x[o], z: d.nodes.z[o] }; });
      if (far.length === 2) { ax = far[1].x - far[0].x; az = far[1].z - far[0].z; } else { ax = far[0].x - x; az = far[0].z - z; }
      const l = Math.hypot(ax, az);
      if (l < 0.5) { ax = 0; az = 0; } else { ax /= l; az /= l; }
    }
    let crossed = car;
    if (this.carDegree[n] >= 3) {
      if (!ax && !az) return null;
      crossed = car.filter((e) => { const v = awayDir(d, e, n); return Math.abs(v.x * ax + v.z * az) < 0.6; });
      if (!crossed.length) return null;
    }
    // směr silnice v uzlu
    const v0 = awayDir(d, crossed[0], n);
    let rx = v0.x, rz = v0.z;
    if (crossed.length >= 2) { const v1 = awayDir(d, crossed[1], n); rx = v0.x - v1.x; rz = v0.z - v1.z; const l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l; }
    if (!ax && !az) { ax = -rz; az = rx; }
    let hw = 0, tram = false, ai = false;
    for (const e of crossed) { const w = d.edges.way[e]; hw = Math.max(hw, kerbToKerb(d.ways.id[w], d.ways.w[w]) / 2); if (d.ways.flags[w] & WAY.TRAM) tram = true; if (d.ways.flags[w] & WAY.AI) ai = true; }
    const sin = Math.abs(ax * rz - az * rx);
    const half = (hw + CURB_GAP) / Math.max(0.5, sin);
    // řadič
    let ctrl = -1, group: 0 | 1 = 0;
    const own = (this.stopsByNode.get(n) ?? []).filter((s) => crossed.includes(s.edge));
    if (own.length) { ctrl = own[0].ctrl; group = own[0].group; }
    else if (d.nodes.flags[n] & NODE.SIGNAL_CROSSING) {
      const best = this.nearestStop(x, z, 45);
      if (best) {
        ctrl = best.ctrl;
        const parallel = axisDiff(best.h, Math.atan2(rx, rz)) < Math.PI / 4;
        group = parallel ? best.group : best.group === 0 ? 1 : 0;
      }
    }
    return {
      id: this.nextId++, node: n, tile, x, z, ax, az, half, hw, ctrl, group, edges: crossed, tram, ai,
      alive: false, peds: [], waiting: 0, danger: false, carWait: 0, holdUntil: 0, pedStamp: -1, carStamp: -1,
    };
  }

  private nearestStop(x: number, z: number, r: number): SignalStop | null {
    let best: SignalStop | null = null, bd = r;
    for (let iz = Math.floor((z - r) / CELL); iz <= Math.floor((z + r) / CELL); iz++) {
      for (let ix = Math.floor((x - r) / CELL); ix <= Math.floor((x + r) / CELL); ix++) {
        for (const s of this.stopGrid.get(gkey(ix, iz)) ?? []) {
          const dd = Math.hypot(s.x - x, s.z - z);
          if (dd < bd) { bd = dd; best = s; }
        }
      }
    }
    return best;
  }
}
