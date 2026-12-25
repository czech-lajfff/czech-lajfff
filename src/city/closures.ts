// Dočasné uzavírky pro chodce (závod, trh, zásah): pásy, do kterých se nevstupuje. Trasy v nich nezačínají ani nevedou,
// kdo je uvnitř, dojde i se svou skupinou k nejbližšímu kraji, a po otevření se vrátí na trasu. Bez three.js.
import { GridIndex } from './spatial';

/** Uzavřený pás kolem úsečky (stejné konce = kruh); `bridge` rozliší mostovku od cesty pod ní, bez něj platí obojí. */
export interface ClosedStrip { ax: number; az: number; bx: number; bz: number; r: number; bridge?: boolean }
export interface Closure {
  strips: readonly ClosedStrip[];
  /** smí se teď během `seconds` přejít po vyznačeném přechodu; bez funkce se nepřechází */
  mayCross?: (ax: number, az: number, bx: number, bz: number, seconds: number) => boolean;
}
type Item = ClosedStrip & { owner: Closure };
interface Point { x: number; z: number }

/** odstup chodců a přihlížejících od kraje pásu (m) */
export const KEEP_CLEAR = 0.9;
/** kam až se od pásu na trasy a místa ptáme */
const REACH = 2.5;
/** kratší cestu ven po vlastní trase chodec dojde, jinak vystoupí ke straně */
const WALK_OUT = 8;
const PACE = 1.3;
/** rychlost útěku (m/s), stejná jako u ostatních chodců */
export const FLEE_PACE = 3.2;
/** tolik lidí nejvýš čeká u jednoho přechodu nebo se zastaví na jednom místě u kraje */
export const MAX_WATCHING = 5;

export interface Depth { depth: number; /** směr ven z pásu */ nx: number; nz: number; /** nejbližší bod osy */ x: number; z: number; strip: ClosedStrip }

export class Closures {
  /** po každé změně obdélník, kde se uzavírky změnily */
  onChange: ((x0: number, z0: number, x1: number, z1: number) => void) | null = null;
  /** roste s každou změnou (mezipaměti) */
  version = 0;
  private readonly owners = new Map<string, Closure>();
  private readonly grid = new GridIndex<Item>(32);
  private readonly found: Item[] = [];

  get size(): number { return this.owners.size; }
  has(id: string): boolean { return this.owners.has(id); }

  /** Vyhlásí, změní nebo (null) zruší uzavírku. */
  set(id: string, closure: Closure | null): void {
    const old = this.owners.get(id);
    if (!old && !closure) return;
    this.version++;
    if (old) { this.grid.removeChunk(id); this.owners.delete(id); }
    if (closure) {
      this.owners.set(id, closure);
      for (const s of closure.strips) {
        const m = s.r + REACH;
        this.grid.add(id, { ...s, owner: closure }, Math.min(s.ax, s.bx) - m, Math.min(s.az, s.bz) - m, Math.max(s.ax, s.bx) + m, Math.max(s.az, s.bz) + m);
      }
    }
    for (const c of [old, closure]) {
      if (!c?.strips.length) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const s of c.strips) {
        x0 = Math.min(x0, s.ax - s.r, s.bx - s.r); x1 = Math.max(x1, s.ax + s.r, s.bx + s.r);
        z0 = Math.min(z0, s.az - s.r, s.bz - s.r); z1 = Math.max(z1, s.az + s.r, s.bz + s.r);
      }
      this.onChange?.(x0 - REACH, z0 - REACH, x1 + REACH, z1 + REACH);
    }
  }

  /** Jak hluboko je bod v pásu rozšířeném o `pad` (nejvýš `REACH`); null = venku. */
  depth(x: number, z: number, bridge: boolean, pad = 0): Depth | null {
    if (!this.owners.size) return null;
    let best: Depth | null = null;
    for (const s of this.near(x, z)) {
      if (s.bridge !== undefined && s.bridge !== bridge) continue;
      const d = depthIn(s, x, z, pad);
      if (d && (!best || d.depth > best.depth)) best = d;
    }
    return best;
  }

  open(x: number, z: number, bridge: boolean, pad = 0): boolean { return !this.depth(x, z, bridge, pad); }

  /** Nejbližší bod venku; v zatáčce se vystupuje i z navazujících pásů. */
  pushOut(x: number, z: number, bridge: boolean, pad: number): Point {
    for (let i = 0; i < 5; i++) {
      const d = this.depth(x, z, bridge, pad);
      if (!d) break;
      x += d.nx * (d.depth + 0.01); z += d.nz * (d.depth + 0.01);
    }
    return { x, z };
  }

  /** Nezasahuje úsečka do uzavírky? */
  openLine(ax: number, az: number, bx: number, bz: number, bridge: boolean, pad = 0): boolean {
    if (!this.owners.size) return true;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6));
    for (let i = 0; i <= n; i++) if (!this.open(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, bridge, pad)) return false;
    return true;
  }

  /** Smí se přejít po vyznačeném přechodu? Souhlasit musí každá uzavírka, přes kterou vede. */
  mayCross(ax: number, az: number, bx: number, bz: number, bridge: boolean, seconds: number): boolean {
    if (!this.owners.size) return true;
    const crossed = new Set<Closure>(), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6));
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      for (const s of this.near(x, z)) if ((s.bridge === undefined || s.bridge === bridge) && depthIn(s, x, z, 0)) crossed.add(s.owner);
    }
    for (const c of crossed) if (!c.mayCross?.(ax, az, bx, bz, seconds)) return false;
    return true;
  }

  /** Uzavřené úseky trasy [od, do] a jestli trasa vede aspoň podél uzavírky. */
  cuts(path: { pts: ArrayLike<number>; cum: readonly number[]; len: number; bridge: boolean }): PathCuts {
    const spans: [number, number][] = [];
    let near = false;
    const { pts, cum } = path;
    for (let i = 0; i + 1 < cum.length; i++) {
      const len = cum[i + 1] - cum[i], n = Math.max(1, Math.ceil(len / 0.7));
      for (let k = 0; k <= n; k++) {
        const f = k / n, d = this.depth(pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * f, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * f, path.bridge, REACH);
        if (!d) continue;
        near = true;
        if (d.depth <= REACH) continue;
        const s = cum[i] + len * f, last = spans[spans.length - 1];
        if (last && s - 0.6 <= last[1]) last[1] = Math.min(path.len, s + 0.6);
        else spans.push([Math.max(0, s - 0.6), Math.min(path.len, s + 0.6)]);
      }
    }
    return { spans, near };
  }

  private near(x: number, z: number): Item[] {
    this.found.length = 0;
    return this.grid.query(x, z, 0, this.found, false);
  }
}

export interface PathCuts { spans: [number, number][]; near: boolean }

function depthIn(s: ClosedStrip, x: number, z: number, pad: number): Depth | null {
  const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2)) : 0;
  const qx = s.ax + ex * t, qz = s.az + ez * t, d = Math.hypot(x - qx, z - qz), depth = s.r + pad - d;
  if (depth <= 0) return null;
  const l = Math.sqrt(l2) || 1;
  // přesně na ose se vystupuje vpravo od směru pásu
  const nx = d > 1e-6 ? (x - qx) / d : l2 > 1e-9 ? -ez / l : 1, nz = d > 1e-6 ? (z - qz) / d : l2 > 1e-9 ? ex / l : 0;
  return { depth, nx, nz, x: qx, z: qz, strip: s };
}

export function spanAt(cuts: PathCuts, s: number, pad = 0): [number, number] | null {
  for (const c of cuts.spans) if (s > c[0] - pad && s < c[1] + pad) return c;
  return null;
}

/** Místo u uzavírky, kam chodec ustoupil a odkud přihlíží. */
export interface Aside { x: number; z: number; /** kam se dívá */ fx: number; fz: number; /** do kdy (Infinity = do otevření) */ until: number; back: boolean }

export interface AsideWalker {
  x: number; z: number; y: number; h: number; s: number; dir: number; vx: number; vz: number; pause: number; seed: number;
  path: { len: number; loop: boolean; bridge: boolean };
  aside?: Aside; asideCheck?: number; runner?: boolean; travelGoal?: unknown; play?: unknown;
}

export interface AsideWorld<P extends AsideWalker> {
  closures: Closures;
  now: number;
  rnd: () => number;
  cuts: (ped: P) => PathCuts;
  /** dá se tam z místa chodce dojít a stát (zeď, voda, vozovka, jiný člověk) */
  free: (ped: P, x: number, z: number, party: readonly P[]) => boolean;
  /** místo na trase, kam se chodec vrací */
  home: (ped: P) => Point;
  /** nejbližší místo trasy k chodci */
  nearest: (ped: P) => number;
  /** kolik lidí už stojí u kraje v okolí bodu */
  watching: (x: number, z: number) => number;
  /** naváže na trasu z místa, kde stojí */
  settle: (ped: P) => void;
}

/** Místa u kraje pásu pro celou skupinu: nejdřív na bližší straně, pak na druhé; null = nikde se nedá stát. */
function asideSpots<P extends AsideWalker>(party: readonly P[], w: AsideWorld<P>): Aside[] | null {
  const ped = party[0], { bridge } = ped.path, d = w.closures.depth(ped.x, ped.z, bridge) ?? w.closures.depth(ped.x, ped.z, bridge, KEEP_CLEAR);
  if (!d) return null;
  for (const side of [1, -1]) for (const gap of [KEEP_CLEAR, 0.6, 0.35]) for (const along of [0, 1.6, -1.6, 3.2, -3.2]) {
    const nx = d.nx * side, nz = d.nz * side, tx = -nz, tz = nx, out: Aside[] = [];
    for (let i = 0; i < party.length; i++) {
      const row = along + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.75, reach = d.strip.r + gap;
      const q = w.closures.pushOut(d.x + nx * reach + tx * row, d.z + nz * reach + tz * row, bridge, gap - 0.05);
      if (!w.closures.open(q.x, q.z, bridge, 0.25) || out.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.55) || !w.free(party[i], q.x, q.z, party)) break;
      out.push({ ...q, fx: d.x + tx * row, fz: d.z + tz * row, until: Infinity, back: false });
    }
    if (out.length === party.length) return out;
  }
  return null;
}

/**
 * Krok chodce u uzavírky; `party` je jeho skupina s vedoucím na prvním místě. Vrací 'walk' nebo 'stand', když chodce
 * vedla uzavírka, a null, když jde dál po své trase (případně už otočený). Nikoho nepřemisťuje skokem.
 */
export function stepClosure<P extends AsideWalker>(ped: P, party: readonly P[], w: AsideWorld<P>, dt: number): 'walk' | 'stand' | null {
  const lead = party[0];
  if (!ped.aside) {
    if (ped !== lead || !beginAside(ped, party, w)) return null;
  }
  let a = ped.aside!;
  if (ped === lead) {
    const cuts = w.cuts(ped), shut = spanAt(cuts, ped.s) !== null;
    // otevřelo se, nebo se dost vynadíval; zavře-li se znovu cestou zpátky, vrátí se na své místo
    if (a.until === Infinity ? !shut : w.now >= a.until || !cuts.near) a.back = true;
    else if (shut) a.back = false;
    if (!a.back && party.some((p) => p.aside && !w.closures.open(p.aside.x, p.aside.z, p.path.bridge))) moveAside(ped, party, w);
  } else a.back = !lead.aside || lead.aside.back;
  a = ped.aside!;
  const goal = a.back ? w.home(ped) : a, dx = goal.x - ped.x, dz = goal.z - ped.z, d = Math.hypot(dx, dz);
  if (d < 0.05) {
    ped.vx = ped.vz = 0;
    if (a.back) { ped.aside = undefined; w.settle(ped); return null; }
    ped.h = Math.atan2(a.fx - ped.x, a.fz - ped.z);
    return 'stand';
  }
  const step = Math.min(d, PACE * dt), v = dt > 0 ? step / dt : 0;
  ped.vx = (dx / d) * v; ped.vz = (dz / d) * v;
  ped.x += (dx / d) * step; ped.z += (dz / d) * step;
  ped.h = Math.atan2(dx, dz);
  return 'walk';
}

/** Další uzavírka překryla místo, kde skupina stojí: najde jí nové, přihlížející od kraje se vrátí na trasu. */
function moveAside<P extends AsideWalker>(ped: P, party: readonly P[], w: AsideWorld<P>): void {
  if (ped.aside!.until < Infinity) { ped.aside!.until = w.now; ped.aside!.back = true; return; }
  if (w.now < (ped.asideCheck ?? 0)) return;
  ped.asideCheck = w.now + 1 + (ped.seed % 8) / 8;
  const spots = asideSpots(party, w);
  if (spots) for (const [i, p] of party.entries()) p.aside = spots[i];
}

/**
 * Útěk od uzavírky: z místa stranou doběhne šikmo k trase a teprve tam na ni naváže. Vrací true, dokud k ní běží,
 * false, když už je na trase a dál utíká jako ostatní.
 */
export function fleeFromAside<P extends AsideWalker>(ped: P, dir: number, w: AsideWorld<P>, dt: number): boolean {
  if (!ped.aside) return false;
  const { len, loop } = ped.path;
  ped.dir = dir; ped.pause = 0; ped.s = w.nearest(ped);
  const on = w.home(ped);
  if (Math.hypot(on.x - ped.x, on.z - ped.z) < 0.3) { ped.aside = undefined; w.settle(ped); return false; }
  const s = ped.s, ahead = s + dir * 3;
  ped.s = loop ? ((ahead % len) + len) % len : Math.max(0, Math.min(len, ahead));
  const goal = w.home(ped), dx = goal.x - ped.x, dz = goal.z - ped.z, d = Math.hypot(dx, dz) || 1, step = Math.min(d, FLEE_PACE * dt);
  ped.s = s;
  ped.x += (dx / d) * step; ped.z += (dz / d) * step;
  ped.vx = (dx / d) * FLEE_PACE; ped.vz = (dz / d) * FLEE_PACE;
  ped.h = Math.atan2(dx, dz);
  return true;
}

function beginAside<P extends AsideWalker>(ped: P, party: readonly P[], w: AsideWorld<P>): boolean {
  const cuts = w.cuts(ped);
  if (!cuts.spans.length) return false;
  const { len, loop } = ped.path, span = spanAt(cuts, ped.s);
  if (!span) {
    // na dohled od kraje se otočí, část lidí se tam napřed zastaví a dívá se
    const ahead = ped.s + ped.dir * 0.5, next = spanAt(cuts, loop ? ((ahead % len) + len) % len : ahead);
    if (!next) return false;
    ped.dir = -ped.dir;
    if (ped.runner || ped.travelGoal || w.rnd() < 0.5 || party.length + w.watching(ped.x, ped.z) > MAX_WATCHING
      || !party.every((p) => w.free(p, p.x, p.z, party))) return false;
    const until = w.now + 12 + w.rnd() * 40;
    for (const p of party) {
      const d = w.closures.depth(p.x, p.z, p.path.bridge, REACH) ?? w.closures.depth(ped.x, ped.z, ped.path.bridge, REACH);
      p.aside = { x: p.x, z: p.z, fx: d?.x ?? p.x + Math.sin(p.h), fz: d?.z ?? p.z + Math.cos(p.h), until, back: false };
      p.play = undefined;
    }
    return true;
  }
  const down = span[0] > 0.01 || loop ? ped.s - span[0] : Infinity, up = span[1] < len - 0.01 || loop ? span[1] - ped.s : Infinity;
  const leave = () => { ped.pause = 0; if (Math.min(down, up) < Infinity) ped.dir = up < down ? 1 : -1; return false; };
  if (Math.min(down, up) <= WALK_OUT || w.now < (ped.asideCheck ?? 0)) return leave();
  ped.asideCheck = w.now + 1 + (ped.seed % 8) / 8;
  const spots = asideSpots(party, w);
  if (!spots) return leave();
  for (const [i, p] of party.entries()) { p.aside = spots[i]; p.play = undefined; p.pause = 0; }
  return true;
}
