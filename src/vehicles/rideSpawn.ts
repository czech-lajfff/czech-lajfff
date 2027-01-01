/**
 * Místa startu režimu Jízda (#1809): čistá logika nad daty načtených dlaždic.
 * Start nikdy na kolejích, přechodu, v křižovatce, tunelu ani na mostě; kola a koloběžky ne na schodech,
 * chodnících ani náměstích. Kolize s domy, vozy a lidmi ověřuje VehicleManager.
 */
import type { RunwayRec } from '../data/regionTypes';
import type { TileData } from '../data/types';
import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';
import { laneOffset } from '../roads/trafficLogic';

export type RideSurface = 'cycle' | 'car';
export interface RidePose { x: number; z: number; h: number }
export interface RideCandidate extends RidePose { width: number; cycleway: boolean }
export type RideTiles = Pick<TileData, 'roads' | 'rails' | 'areas'>;

const CAR_STREETS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street']);
const CALM_STREETS = new Set(['tertiary', 'unclassified', 'residential', 'living_street']);
/** cesty, jejichž uzly tvoří křižovatky */
const DRIVABLE = new Set([...CAR_STREETS, 'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary_link',
  'secondary_link', 'tertiary_link', 'service', 'road']);
const WALKWAYS = new Set(['footway', 'path', 'cycleway', 'pedestrian']);
/** dosah, do kterého má cyklostezka přednost před ulicí (m) */
const CYCLEWAY_REACH = 300;
const JUNCTION_R = 14, CROSSING_R = 8, RAIL_R = 2.6, CELL = 32;

interface Seg { ax: number; az: number; bx: number; bz: number }

function segDistance(x: number, z: number, s: Seg): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
}

function intersection(a: Seg, b: Seg): [number, number] | null {
  const rx = a.bx - a.ax, rz = a.bz - a.az, sx = b.bx - b.ax, sz = b.bz - b.az;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((b.ax - a.ax) * sz - (b.az - a.az) * sx) / den, u = ((b.ax - a.ax) * rz - (b.az - a.az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a.ax + rx * t, a.az + rz * t] : null;
}

/** mřížka: položka se zapíše do všech buněk, kam zasahuje s okrajem */
class Grid<T> {
  private cells = new Map<string, T[]>();
  add(item: T, x0: number, z0: number, x1: number, z1: number, margin: number): void {
    for (let j = Math.floor((Math.min(z0, z1) - margin) / CELL); j <= Math.floor((Math.max(z0, z1) + margin) / CELL); j++)
      for (let i = Math.floor((Math.min(x0, x1) - margin) / CELL); i <= Math.floor((Math.max(x0, x1) + margin) / CELL); i++) {
        const key = `${i},${j}`, list = this.cells.get(key);
        if (list) list.push(item); else this.cells.set(key, [item]);
      }
  }
  at(x: number, z: number): readonly T[] { return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []; }
  /** všechny položky ze všech buněk obdélníku kolem úsečky */
  around(x0: number, z0: number, x1: number, z1: number): Set<T> {
    const out = new Set<T>();
    for (let j = Math.floor(Math.min(z0, z1) / CELL); j <= Math.floor(Math.max(z0, z1) / CELL); j++)
      for (let i = Math.floor(Math.min(x0, x1) / CELL); i <= Math.floor(Math.max(x0, x1) / CELL); i++)
        for (const item of this.cells.get(`${i},${j}`) ?? []) out.add(item);
    return out;
  }
}

function segments(p: ArrayLike<number>, each: (s: Seg) => void): void {
  for (let i = 0; i + 3 < p.length; i += 2) each({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3] });
}

/** Zakázaná místa: křižovatky, přechody, koleje a náměstí z dodaných dlaždic. */
export class RideHazards {
  private points = new Grid<{ x: number; z: number; r: number }>();
  private rails = new Grid<Seg>();
  private plazas: ArrayLike<number>[] = [];

  constructor(tiles: Iterable<RideTiles>) {
    const degree = new Map<string, { x: number; z: number; n: number }>();
    const node = (x: number, z: number) => {
      const key = `${Math.round(x * 5)},${Math.round(z * 5)}`, hit = degree.get(key);
      if (hit) hit.n++; else degree.set(key, { x, z, n: 1 });
    };
    const streets = new Grid<Seg>(), walks: Seg[] = [];
    for (const tile of tiles) {
      for (const road of tile.roads) {
        if (road.tunnel) continue;
        if (DRIVABLE.has(road.t)) segments(road.p, s => {
          node(s.ax, s.az); node(s.bx, s.bz);
          streets.add(s, s.ax, s.az, s.bx, s.bz, 0);
        });
        else if (WALKWAYS.has(road.t)) segments(road.p, s => walks.push(s));
      }
      for (const rail of tile.rails) if (!rail.tunnel) segments(rail.p, s => this.rails.add(s, s.ax, s.az, s.bx, s.bz, RAIL_R));
      for (const area of tile.areas) if (area.k === 'plaza') this.plazas.push(area.p);
    }
    for (const { x, z, n } of degree.values()) if (n >= 3) this.points.add({ x, z, r: JUNCTION_R }, x, z, x, z, JUNCTION_R);
    for (const walk of walks) for (const street of streets.around(walk.ax, walk.az, walk.bx, walk.bz)) {
      const hit = intersection(walk, street);
      if (hit) this.points.add({ x: hit[0], z: hit[1], r: CROSSING_R }, hit[0], hit[1], hit[0], hit[1], CROSSING_R);
    }
  }

  /** `surface: 'cycle'` navíc vylučuje náměstí (chodci) */
  blocked(x: number, z: number, surface: RideSurface): boolean {
    if (this.points.at(x, z).some(p => Math.hypot(x - p.x, z - p.z) < p.r)) return true;
    if (this.rails.at(x, z).some(s => segDistance(x, z, s) < RAIL_R)) return true;
    return surface === 'cycle' && this.plazas.some(p => insideRing(x, z, p));
  }
}

function insideRing(x: number, z: number, p: ArrayLike<number>): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  return inside;
}

/** Body na ose vhodných cest (bez mostů a tunelů), po 8 m. */
export function rideCandidates(tiles: Iterable<RideTiles>, surface: RideSurface): RideCandidate[] {
  const out: RideCandidate[] = [];
  for (const tile of tiles) for (const road of tile.roads) {
    const cycleway = road.t === 'cycleway';
    if (road.tunnel || road.bridge || road.bp) continue;
    if (surface === 'car' ? !CAR_STREETS.has(road.t) : !cycleway && !CALM_STREETS.has(road.t)) continue;
    segments(road.p, ({ ax, az, bx, bz }) => {
      const len = Math.hypot(bx - ax, bz - az), h = Math.atan2(bx - ax, bz - az);
      for (let along = 4; along < len - 3; along += 8) {
        const f = along / len;
        out.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, h, width: road.w, cycleway });
      }
    });
  }
  return out;
}

/** Posun vpravo od osy po směru `h` (heading 0 = +z, vpravo je (−cos h, sin h)). */
export function rightOf(pose: RidePose, offset: number): RidePose {
  return { x: pose.x - Math.cos(pose.h) * offset, z: pose.z + Math.sin(pose.h) * offset, h: pose.h };
}

/** Kraj vozovky pro kolo a koloběžku. */
export function cyclePose(c: RideCandidate): RidePose {
  return rightOf(c, c.cycleway ? Math.min(0.6, c.width / 4) : Math.max(0, c.width / 2 - 0.7));
}

/** Pravý jízdní pruh po směru jízdy podle dopravního grafu; bez grafu polovina pravé strany. */
export function carPose(c: RideCandidate, graph: RoadGraph | null): RidePose {
  const at = graph?.nearest(c.x, c.z, 'car', 6);
  if (!graph || !at) return rightOf(c, c.width / 4);
  const way = graph.wayOf(at.edge), flags = graph.d.edges.flags[at.edge];
  const forward = (flags & EDGE.CAR_F) !== 0, backward = (flags & EDGE.CAR_B) !== 0;
  const point = graph.pointAt(at.edge, at.s);
  const along = Math.cos(point.h - c.h) >= 0;
  const h = (forward && backward ? along : forward) ? point.h : point.h + Math.PI;
  return rightOf({ x: point.x, z: point.z, h }, laneOffset(graph.d.ways.w[way], graph.d.ways.lanes[way], !(forward && backward), 0));
}

/**
 * Nejbližší bezpečné místo: kola a koloběžky nejdřív cyklostezka do 300 m, pak klidná ulice.
 * `fits` ověří kolize, vozy a lidi ve světě; volá se jen do prvního úspěchu.
 */
export function pickRideSpot(
  origin: { x: number; z: number }, candidates: readonly RideCandidate[], surface: RideSurface,
  hazards: RideHazards, graph: RoadGraph | null, fits: (pose: RidePose, road: RideCandidate) => boolean,
): RidePose | null {
  const near = candidates.map(c => ({ c, d: Math.hypot(c.x - origin.x, c.z - origin.z) })).sort((a, b) => a.d - b.d);
  const groups = surface === 'cycle'
    ? [near.filter(n => n.c.cycleway && n.d <= CYCLEWAY_REACH), near.filter(n => !n.c.cycleway), near.filter(n => n.c.cycleway && n.d > CYCLEWAY_REACH)]
    : [near];
  for (const group of groups) for (const { c } of group) {
    const pose = surface === 'car' ? carPose(c, graph) : cyclePose(c);
    if (!hazards.blocked(pose.x, pose.z, surface) && fits(pose, c)) return pose;
  }
  return null;
}

/** Člověk z kteréhokoli zdroje (chodci, skupinky, dav, sedící, posádky). Bez `y` platí pro každou výšku. */
export interface RidePerson { x: number; z: number; y?: number }
/** kolem obrysu prostředku nesmí při startu nikdo stát (m) */
export const PEOPLE_CLEAR = 3;
/** dosah a půlšířka volné cesty před prostředkem (m) */
const PATH = 12, PATH_HALF = 2.5;
/** od jaké výšky vozu (dodávka, sanitka, hasiči) start hledá širokou ulici, jak širokou a jak daleko vpřed (m) */
export const BIG_HEIGHT = 2.1, WIDE_STREET = 10, WIDE_AHEAD = 80;

/**
 * Zvolený úsek i navazující silnice ve směru jízdy jsou široké aspoň `WIDE_STREET` do `WIDE_AHEAD` metrů,
 * aby velký vůz neměl před sebou hned uličky a průjezdy. Bez silničního grafu to ověřit nejde (platí ústup).
 */
export function wideStart(pose: RidePose, road: RideCandidate, graph: RoadGraph | null): boolean {
  if (road.width < WIDE_STREET || !graph) return false;
  // z osy úseku stejným dotazem jako `carPose`: z posunutého pruhu by mohla vyjít sousední hrana
  const at = graph.nearest(road.x, road.z, 'car', 6);
  if (!at) return false;
  const { a, b } = graph.d.edges;
  /** délka hrany a směr, kterým se z ní v daném smyslu vyjíždí a kterým se na ni vjíždí */
  const shape = (e: number, forward: boolean) => {
    let length = 0, first = NaN, last = NaN;
    graph.forEachSeg(e, (ax, az, bx, bz) => {
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 1e-6) return;
      length += l; last = Math.atan2(bx - ax, bz - az);
      if (Number.isNaN(first)) first = last;
    });
    return forward ? { length, into: first, out: last } : { length, into: last + Math.PI, out: first + Math.PI };
  };
  const turn = (h: number, to: number) => Math.abs(Math.atan2(Math.sin(to - h), Math.cos(to - h)));
  let edge = at.edge, forward = Math.cos(graph.pointAt(at.edge, at.s).h - pose.h) >= 0, driven = 0;
  let current = shape(edge, forward), ahead = forward ? current.length - at.s : at.s;
  for (let step = 0; step < 40; step++) {
    if (!graph.allowed(edge, forward, 'car') || graph.d.ways.w[graph.wayOf(edge)] < WIDE_STREET) return false;
    driven += ahead;
    if (driven >= WIDE_AHEAD) return true;
    // dál po silnici, která z uzlu pokračuje nejrovněji, nejvýš 45° stranou
    const node = forward ? b[edge] : a[edge];
    let next = -1, best = Math.PI / 4, nextForward = true;
    for (let k = graph.adjStart[node]; k < graph.adjStart[node + 1]; k++) {
      const e = graph.adjEdge[k], f = a[e] === node;
      if (e === edge || !graph.allowed(e, f, 'car')) continue;
      const angle = turn(current.out, shape(e, f).into);
      if (angle < best) { next = e; best = angle; nextForward = f; }
    }
    if (next < 0) return false;
    edge = next; forward = nextForward; current = shape(edge, forward); ahead = current.length;
  }
  return false;
}

/** Vzdálenost bodu od obrysu prostředku (půdorys `halfL` × `halfW` natočený po směru `h`). */
export function outlineDistance(pose: RidePose, halfL: number, halfW: number, x: number, z: number): { d: number; along: number; side: number } {
  const fx = Math.sin(pose.h), fz = Math.cos(pose.h), dx = x - pose.x, dz = z - pose.z;
  const along = dx * fx + dz * fz, side = dz * fx - dx * fz;
  return { d: Math.hypot(Math.max(0, Math.abs(along) - halfL), Math.max(0, Math.abs(side) - halfW)), along, side };
}

/** Někdo do 3 m od obrysu nebo v cestě před prostředkem; `y` = povrch pod ním. */
export function crowded(pose: RidePose, y: number, halfL: number, halfW: number,
  people: (x: number, z: number, r: number) => readonly RidePerson[]): boolean {
  return people(pose.x, pose.z, Math.max(halfL, halfW) + PATH).some(p => {
    if (p.y !== undefined && Math.abs(p.y - y) > 3) return false;
    const { d, along, side } = outlineDistance(pose, halfL, halfW, p.x, p.z);
    return d < PEOPLE_CLEAR || (along > 0 && along < PATH + PATH_HALF && Math.abs(side) < PATH_HALF);
  });
}

export interface RideGround {
  /** povrch pod bodem; `yHint` vybere patro, bez něj nejvyšší */
  height(x: number, z: number, yHint?: number): number;
  /** pevná překážka pro vozidlo stojící ve výšce `y` */
  blocked(x: number, z: number, y: number): boolean;
}
/** o kolik smí být povrch vedle vozovky výš, než jde o koryto pod zdí */
const TRENCH = 2;
/** kolik metrů před prostředkem musí být souvislý povrch bez překážky */
const DRIVE_OFF = 15;

/** Z místa se dá odjet: není v korytě pod okolním povrchem a vpřed vede povrch bez schodu a překážky. */
export function canDriveOff(pose: RidePose, ground: RideGround): boolean {
  const start = ground.height(pose.x, pose.z), fx = Math.sin(pose.h), fz = Math.cos(pose.h);
  for (const side of [-1, 1]) for (const d of [3, 5, 7])
    if (ground.height(pose.x - fz * side * d, pose.z + fx * side * d) - start > TRENCH) return false;
  let y = start;
  for (let d = 1; d <= DRIVE_OFF; d++) {
    const x = pose.x + fx * d, z = pose.z + fz * d, next = ground.height(x, z, y + 1);
    if (Math.abs(next - y) > 0.5 || ground.blocked(x, z, next)) return false;
    y = next;
  }
  return true;
}

/** Místa na dráze od prahu (stejný práh i směr jako pronajímané letadlo na letišti), po 60 m. */
export function runwayPoses(runway: RunwayRec): RidePose[] {
  const end = runway.ends[1];
  const hx = Math.sin(end.course), hz = -Math.cos(end.course);
  const out: RidePose[] = [];
  for (let along = 40; along < Math.min(runway.length / 2, 600); along += 60)
    out.push({ x: end.x + hx * along, z: end.z + hz * along, h: Math.atan2(hx, hz) });
  return out;
}

/** Od břehu a mostu aspoň tolik metrů volné vody kolem středu plavidla. */
export const WATER_MARGIN = 15;
const WATER_RUN = 40;

/**
 * Směr startu plavidla (příď = (sin h, cos h)): nejbližší k `preferred`, ve kterém je 40 m volné vody.
 * Vrací null, když je do 15 m břeh či most nebo volný směr není. `open` = volná voda bez mostu nad ní.
 */
export function openWaterHeading(x: number, z: number, preferred: number, open: (x: number, z: number) => boolean): number | null {
  if (!open(x, z)) return null;
  for (const radius of [WATER_MARGIN / 2, WATER_MARGIN]) for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    if (!open(x + Math.sin(a) * radius, z + Math.cos(a) * radius)) return null;
  }
  for (let i = 0; i <= 8; i++) for (const side of i === 0 || i === 8 ? [1] : [1, -1]) {
    const h = preferred + side * i * Math.PI / 8;
    let clear = true;
    for (let d = WATER_MARGIN + 5; clear && d <= WATER_RUN; d += 5) clear = open(x + Math.sin(h) * d, z + Math.cos(h) * d);
    if (clear) return h;
  }
  return null;
}
