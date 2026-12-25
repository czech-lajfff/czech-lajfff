// Průjezdný profil tramvají: co má sloupek nebo podstavec, nesmí stát tam, kudy projede vůz. Umístění značek,
// semaforů, lamp a mobiliáře vychází ze šířky vozovky, a kde je tramvajový pás vedle ní, vyšlo dřív do kolejí.
// Vůz u kamery jede po koleji z OSM (TramOverhead.trackAxis), osa z GTFS platí jen tam, kde rovnoběžná kolej chybí.
// Čistá logika bez three.js a DOM.
import type { RailRec, RoadRec } from '../data/types';
import { offsetPolyline } from './trackGeom';

/** pravostranný provoz: kolej 1,6 m vpravo od osy GTFS, která vede mezi kolejemi (koleje z OSM jsou ±1,5–1,7 m) */
export const TRACK_OFFSET = 1.6;
/** polovina šířky vozu (2,5 m) a volný prostor vedle něj (m) */
export const TRAM_HALF = 1.25;
export const TRAM_MARGIN = 0.15;
/** vybočení čela a středu vozu v oblouku o poloměru R je asi SWEEP / R; nejvýš SWEEP_MAX (m) */
const SWEEP = 19, SWEEP_MAX = 0.9;
/** oblouk se měří na úseku a tolik metrů před ním a za ním */
const BEND = 6;
/** kolej z OSM nahrazuje osu GTFS do této vzdálenosti (jako TramOverhead.trackAxis) a při souběhu |cos| ≥ PARALLEL */
const ALIGN = 3, PARALLEL = 0.84;
const CELL = 16, REACH = 4;
/** o kolik mohou kusy kolejí v datech přesahovat hranici své dlaždice (dnes nejvýš 42 m); hledá se tak daleko jen na přání */
export const RAIL_OVERHANG = 46;
/** lampa mezi kolejemi má k oběma nejvýš tolik m */
const BETWEEN = 3;
/** hledání volného místa: krok a nejdál od původního místa (m) */
const STEP = 0.25, SHIFT_MAX = 9;
/** označník se smí posunout podél nástupiště nejvýš o tolik m */
const STOP_ALONG = 14;

/** úsek koleje, polovina průjezdného profilu na něm a zda vede po mostě (null = osa GTFS to neříká) */
interface TrackSeg { ax: number; az: number; bx: number; bz: number; half: number; bridge: boolean | null }
type Cells = Map<number, TrackSeg[]>;
const cellKey = (ix: number, iz: number) => (ix + 32768) * 65536 + iz + 32768;

/** poloměr označníku zastávky (m) */
export const STOP_POLE_R = 0.15;

export interface Spot { x: number; z: number }

/** rozdělí osu koleje na úseky s rozšířením v oblouku a zařadí je do mřížky */
function addTrack(cells: Cells, p: ArrayLike<number>, bridge: boolean | null, seen?: Set<string>): void {
  const n = p.length / 2;
  if (n < 2) return;
  const cum = new Float64Array(n), turn = new Float64Array(n);
  let last = NaN;
  for (let i = 1; i < n; i++) {
    const dx = p[2 * i] - p[2 * i - 2], dz = p[2 * i + 1] - p[2 * i - 1], len = Math.hypot(dx, dz);
    cum[i] = cum[i - 1] + len;
    if (len < 1e-6) continue;
    const h = Math.atan2(dx, dz);
    if (!Number.isNaN(last)) turn[i - 1] = Math.abs(Math.atan2(Math.sin(h - last), Math.cos(h - last)));
    last = h;
  }
  for (let i = 1; i < n; i++) {
    const ax = p[2 * i - 2], az = p[2 * i - 1], bx = p[2 * i], bz = p[2 * i + 1], len = cum[i] - cum[i - 1];
    if (len < 1e-6) continue;
    if (seen) {
      const key = `${Math.round(ax * 4)},${Math.round(az * 4)},${Math.round(bx * 4)},${Math.round(bz * 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }
    let bend = 0;
    for (let k = i - 1; k >= 0 && cum[i - 1] - cum[k] <= BEND; k--) bend += turn[k];
    for (let k = i; k < n && cum[k] - cum[i] <= BEND; k++) bend += turn[k];
    const s: TrackSeg = { ax, az, bx, bz, bridge, half: TRAM_HALF + TRAM_MARGIN + Math.min(SWEEP_MAX, SWEEP * bend / (len + 2 * BEND)) };
    const x0 = Math.floor((Math.min(ax, bx) - REACH) / CELL), x1 = Math.floor((Math.max(ax, bx) + REACH) / CELL);
    const z0 = Math.floor((Math.min(az, bz) - REACH) / CELL), z1 = Math.floor((Math.max(az, bz) + REACH) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = cellKey(ix, iz), a = cells.get(k);
      if (a) a.push(s); else cells.set(k, [s]);
    }
  }
}

const stepLists = new Map<string, [number, number][]>();
/** posuny [podél, napříč] od nejbližšího; dál než 4 m napříč (za druhou kolej) se počítá za víc */
function steps(max: number, along: number): readonly [number, number][] {
  const key = `${max}/${along}`, known = stepLists.get(key);
  if (known) return known;
  const list: [number, number][] = [], cost = ([u, v]: [number, number]) => Math.abs(u) + Math.min(4, Math.abs(v)) + 3 * Math.max(0, Math.abs(v) - 4);
  const du = along ? 1 : 2 * STEP, dv = along ? 2 * STEP : STEP;
  for (let u = -along; u <= along; u += du) for (let v = -max; v <= max; v += dv) if (u || v) list.push([u, v]);
  list.sort((a, b) => cost(a) - cost(b) || b[1] - a[1] || a[0] - b[0]);
  stepLists.set(key, list);
  return list;
}

type Along = readonly [number, number];
/** vede kolej do 45° (cos = cosinus krajního úhlu) od směru along? Trasa, která koleje kříží, není v průjezdu, ale na přechodu přes něj. */
function parallel(s: TrackSeg, along?: Along, cos = Math.SQRT1_2): boolean {
  if (!along) return true;
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  return Math.abs(dx * along[0] + dz * along[1]) > cos * Math.hypot(dx, dz);
}

const at = { x: 0, z: 0 };
/** vzdálenost bodu od úseku, nejbližší bod do `at` */
function distTo(s: TrackSeg, x: number, z: number): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz)));
  at.x = s.ax + dx * t; at.z = s.az + dz * t;
  return Math.hypot(x - at.x, z - at.z);
}

/** dlaždice „tx,tz“, kterými vedou tramvaje (osy GTFS s rezervou na posun koleje) */
export function tramTileKeys(shapes: Iterable<ArrayLike<number>>, tile = 500): string[] {
  const keys = new Set<string>();
  for (const p of shapes) for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 50));
    for (let k = 0; k <= n; k++) for (const dx of [-8, 8]) for (const dz of [-8, 8]) {
      keys.add(`${Math.floor((ax + (bx - ax) * k / n + dx) / tile)},${Math.floor((az + (bz - az) * k / n + dz) / tile)}`);
    }
  }
  return [...keys];
}

export class TramClearance {
  private readonly lines: Cells = new Map();
  /** koleje z OSM po načtených dlaždicích */
  private readonly rails = new Map<string, Cells>();

  /** osy linek tramvají z GTFS (bez posunu na kolej) */
  constructor(shapes: Iterable<ArrayLike<number>>, private readonly tile = 500) {
    const seen = new Set<string>();
    for (const p of shapes) addTrack(this.lines, offsetPolyline(p, TRACK_OFFSET), null, seen);
  }

  addTile(key: string, rails: readonly RailRec[]): void {
    const cells: Cells = new Map();
    for (const r of rails) if (r.t === 'tram' && !r.tunnel) addTrack(cells, r.p, !!r.bridge);
    this.rails.set(key, cells);
  }

  removeTile(key: string): void { this.rails.delete(key); }

  /**
   * Stojí kruh o poloměru r v průjezdném profilu? bridge = prvek stojí na mostě (true) nebo na zemi (false): kolej v jiné
   * úrovni mu nevadí; bez údaje platí obě. reach = jak daleko za hranicí dlaždice hledat její koleje.
   */
  blocked(x: number, z: number, r: number, bridge?: boolean, reach = REACH): boolean {
    const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    let hit = false;
    this.eachRails(x, z, (cells) => {
      if (!hit) for (const s of cells.get(k) ?? []) if ((bridge === undefined || s.bridge === bridge) && distTo(s, x, z) < s.half + r) { hit = true; break; }
    }, reach);
    if (hit) return true;
    for (const s of this.lines.get(k) ?? []) if (distTo(s, x, z) < s.half + r && !this.replaced(s, at.x, at.z)) return true;
    return false;
  }

  /** vzdálenost od osy nejbližší koleje z OSM do REACH m, jinak Infinity; along = jen koleje zhruba tímto směrem */
  railDistance(x: number, z: number, bridge?: boolean, along?: Along, cos?: number): number {
    const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    let best = REACH;
    this.eachRails(x, z, (cells) => { for (const s of cells.get(k) ?? []) if ((bridge === undefined || s.bridge === bridge) && parallel(s, along, cos)) best = Math.min(best, distTo(s, x, z)); });
    return best < REACH ? best : Infinity;
  }

  /** leží bod mezi dvěma souběžnými kolejemi (každá na jiné straně do 3 m)? */
  between(x: number, z: number, along?: Along): boolean {
    const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL)), sides: { nx: number; nz: number }[] = [];
    let hit = false;
    this.eachRails(x, z, (cells) => {
      if (!hit) for (const s of cells.get(k) ?? []) {
        const d = distTo(s, x, z);
        if (d > BETWEEN || d < 0.01 || !parallel(s, along)) continue;
        const nx = (at.x - x) / d, nz = (at.z - z) / d;
        if (sides.some((q) => q.nx * nx + q.nz * nz < -0.9)) { hit = true; break; }
        sides.push({ nx, nz });
      }
    });
    return hit;
  }

  /** zasahuje do profilu obdélník s polovinami stran hx, hz otočený o h? */
  boxBlocked(x: number, z: number, hx: number, hz: number, h: number, bridge?: boolean): boolean {
    const c = Math.cos(h), s = Math.sin(h);
    for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) if (this.blocked(x + u * hx * c + v * hz * s, z - u * hx * s + v * hz * c, 0, bridge)) return true;
    return false;
  }

  /**
   * Nejbližší volné místo pro prvek, který stojí v profilu: od původního místa směrem (ox, oz) od silnice, nejvýš
   * o krok i zpátky k ní. free = místo jinak vyhovuje (není na vozovce). Null = není kam, prvek se vynechá.
   */
  fit(x: number, z: number, ox: number, oz: number, r: number, free: (x: number, z: number) => boolean = () => true, bridge?: boolean): Spot | null {
    // ani úzký pruh mezi dvěma kolejemi není místo pro sloupek, i když by ho vozy těsně minuly
    const bad = (px: number, pz: number) => this.blocked(px, pz, r, bridge) || this.between(px, pz);
    if (!bad(x, z)) return { x, z };
    for (let d = STEP; d <= SHIFT_MAX; d += STEP) for (const s of d === STEP ? [-d, d] : [d]) {
      const nx = x + ox * s, nz = z + oz * s;
      if (!bad(nx, nz) && free(nx, nz)) return { x: nx, z: nz };
    }
    return null;
  }

  /** označník zastávky: jako fit, a když napříč kolejí místo není, i o kus vedle podél nástupiště (tečna k (ox, oz)) */
  fitStop(x: number, z: number, ox: number, oz: number, r: number, free: (x: number, z: number) => boolean): Spot | null {
    for (let a = 0; a <= STOP_ALONG; a++) for (const s of a ? [-a, a] : [0]) {
      const p = this.fit(x - oz * s, z + ox * s, ox, oz, r, free);
      if (p) return p;
    }
    return null;
  }

  /**
   * Totéž pro obdélník: nejbližší volné místo do `max` m napříč kolejí a `along` m podél ní (přístřešek zastávky se smí
   * posunout podél nástupiště; na druhou stranu ulice až když jinde místo není). free = místo jinak vyhovuje. `turn` =
   * prvek přešel na druhou stranu koleje a má se otočit.
   */
  fitBox(x: number, z: number, hx: number, hz: number, h: number, free: (x: number, z: number, h: number) => boolean, max = 4, along = 0, bridge?: boolean): (Spot & { turn: boolean }) | null {
    if (!this.boxBlocked(x, z, hx, hz, h, bridge)) return { x, z, turn: false };
    const away = this.away(x, z);
    for (const [u, v] of steps(max, along)) {
      const nx = x + away.x * v - away.z * u, nz = z + away.z * v + away.x * u, turn = away.d + v < 0, nh = turn ? h + Math.PI : h;
      if (!this.boxBlocked(nx, nz, hx, hz, nh, bridge) && free(nx, nz, nh)) return { x: nx, z: nz, turn };
    }
    return null;
  }

  /** směr od nejbližší koleje k bodu a jeho vzdálenost od ní */
  private away(x: number, z: number): Spot & { d: number } {
    const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    let best = Infinity, dx = 1, dz = 0;
    const look = (cells: Cells) => {
      for (const s of cells.get(k) ?? []) {
        const d = distTo(s, x, z);
        if (d >= best) continue;
        best = d;
        const l = Math.hypot(s.bx - s.ax, s.bz - s.az), nx = -(s.bz - s.az) / l, nz = (s.bx - s.ax) / l;
        const side = (x - at.x) * nx + (z - at.z) * nz < 0 ? -1 : 1;
        dx = nx * side; dz = nz * side;
      }
    };
    this.eachRails(x, z, look);
    if (best === Infinity) look(this.lines);
    return { x: dx, z: dz, d: best === Infinity ? 0 : best };
  }

  /** má osa GTFS v bodě rovnoběžnou kolej z OSM, po které vůz opravdu jede? */
  private replaced(s: TrackSeg, x: number, z: number): boolean {
    const k = cellKey(Math.floor(x / CELL), Math.floor(z / CELL)), l = Math.hypot(s.bx - s.ax, s.bz - s.az);
    let found = false;
    this.eachRails(x, z, (cells) => {
      if (!found) for (const o of cells.get(k) ?? []) {
        const cos = Math.abs((o.bx - o.ax) * (s.bx - s.ax) + (o.bz - o.az) * (s.bz - s.az)) / (l * Math.hypot(o.bx - o.ax, o.bz - o.az));
        if (cos >= PARALLEL && distTo(o, x, z) <= ALIGN) { found = true; break; }
      }
    });
    return found;
  }

  /** koleje dlaždic, které zasahují do okolí bodu */
  private eachRails(x: number, z: number, fn: (cells: Cells) => void, reach = REACH): void {
    const T = this.tile;
    for (let tx = Math.floor((x - reach) / T); tx <= Math.floor((x + reach) / T); tx++) {
      for (let tz = Math.floor((z - reach) / T); tz <= Math.floor((z + reach) / T); tz++) {
        const cells = this.rails.get(`${tx},${tz}`);
        if (cells) fn(cells);
      }
    }
  }
}

const CAR_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

/** leží bod na vozovce některé ze silnic? (rezerva k obrubníku v m) */
export function onRoad(roads: readonly RoadRec[], x: number, z: number, margin = 0.2): boolean {
  for (const r of roads) {
    if (!CAR_ROADS.has(r.t) || r.tunnel) continue;
    const p = r.p, lim = r.w / 2 + margin;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < lim) return true;
    }
  }
  return false;
}
