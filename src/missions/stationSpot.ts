// Kde u stanice stojí služební vůz: na ploše u vrat mimo vozovku i chodník a s volným výjezdem, jinak na stání u obrubníku.
import type { AreaRec } from '../data/types';
import { pointInArea } from '../world/Terrain';
import { EDGE, ROAD_CLASSES, WAY } from '../data/roadCodec.mjs';
import { SIDEWALK_MIN_W, SIDEWALK_W } from '../roads/walkGauge';
import type { RoadGraph } from '../roads/RoadGraph';
import { clearOfCrossings, clearOfWalls, type Ground } from './incidentSites';
import { LONG_BODY, rearBlocked } from '../player/longChase';

interface Point { x: number; z: number }
export interface StationSpot extends Point { h: number }
interface Body { readonly length: number; readonly width: number }

/** plocha u vrat nejvýš tak daleko od vchodu (m) */
const YARD = 34;
/** od plochy musí vůz vyjet rovně na vozovku do této vzdálenosti (m) */
const WAY_OUT = 26;
/** parkovací stání se hledá nejdřív blízko, pak do krajní vzdálenosti od vjezdu (m) */
const NEAR = 60, FAR = 120;
/** stání u obrubníku takhle blízko vchodu je lepší než plocha, na které by vůz stál přes chodník (m) */
const KERB = 40;
/** o tolik metrů dál od vchodu se vyplatí stát čelem k ulici, odkud vůz vyjede rovně (m) */
const FACING_BONUS = 10;
/** o tolik metrů dál od vchodu se vyplatí parkoviště */
const PARKING_BONUS = 20;
const SERVICE = ROAD_CLASSES.indexOf('service');

interface Way { ax: number; az: number; bx: number; bz: number; /** volno od osy (m) */ clear: number; /** ulice, příjezd ke dvoru nebo pěší cesta */ kind: 'street' | 'service' | 'foot'; /** šířka chodníku vlevo a vpravo ve směru úseku (m) */ walk: readonly [number, number] }

function distance(p: Point, w: Pick<Way, 'ax' | 'az' | 'bx' | 'bz'>): number {
  const dx = w.bx - w.ax, dz = w.bz - w.az, l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((p.x - w.ax) * dx + (p.z - w.az) * dz) / l)) : 0;
  const x = p.x - w.ax - dx * t, z = p.z - w.az - dz * t;
  return Math.sqrt(x * x + z * z);
}

/** Leží bod na chodníku podél ulice? */
function onWalk(p: Point, w: Way): boolean {
  const right = (p.z - w.az) * (w.bx - w.ax) - (p.x - w.ax) * (w.bz - w.az) > 0, width = w.walk[right ? 1 : 0];
  return width > 0 && distance(p, w) < w.clear + width;
}

/** Podklad: na parkoviště vůz patří, na zeleň ne. */
export type Lot = (p: Point) => 'parking' | 'green' | null;

const PARKING = new Set<AreaRec['k']>(['parking', 'parking_gravel']);
/** volná i zastavěná plocha, na kterou se smí; ostatní druhy jsou zeleň, hřiště, trať nebo stavba */
const PAVED = new Set<AreaRec['k']>([...PARKING, 'square', 'plaza', 'industrial', 'brownfield']);
export function lotAt(areas: readonly AreaRec[], p: Point): ReturnType<Lot> {
  let green = false;
  for (const a of areas) if ((PARKING.has(a.k) || !PAVED.has(a.k)) && pointInArea(p.x, p.z, a)) { if (PARKING.has(a.k)) return 'parking'; green = true; }
  return green ? 'green' : null;
}

/** Vede kolem bodu živý plot? Úseky jsou po šesti číslech, viz `TileData.hedges`. */
export function hedgeNear(hedges: ArrayLike<number>, p: Point, clear = 0.8): boolean {
  for (let i = 0; i < hedges.length; i += 6)
    if (distance(p, { ax: hedges[i], az: hedges[i + 1], bx: hedges[i + 2], bz: hedges[i + 3] }) < clear) return true;
  return false;
}

/** nejvzdálenější bod, na který se hledání plochy u vrat ptá, od vchodu (m) */
const LOOK = YARD + WAY_OUT + 6;

/** Podklad a živé ploty kolem vchodu: z dlaždice se jednou vybere okolí, aby se každý bod neporovnával s celou. */
export function yardGround<T extends { areas: readonly AreaRec[]; hedges?: ArrayLike<number> }>(door: readonly [number, number], tileAt: (p: Point) => T | undefined): { lot: Lot; hedged: (p: Point) => boolean } {
  const [x, z] = door, near = new Map<T, { areas: { a: AreaRec; x0: number; x1: number; z0: number; z1: number }[]; hedges: number[] }>();
  const around = (p: Point) => {
    const tile = tileAt(p);
    if (!tile) return null;
    let found = near.get(tile);
    if (!found) {
      near.set(tile, found = { areas: [], hedges: [] });
      for (const a of tile.areas) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let i = 0; i < a.p.length; i += 2) { x0 = Math.min(x0, a.p[i]); x1 = Math.max(x1, a.p[i]); z0 = Math.min(z0, a.p[i + 1]); z1 = Math.max(z1, a.p[i + 1]); }
        if (x0 < x + LOOK && x1 > x - LOOK && z0 < z + LOOK && z1 > z - LOOK) found.areas.push({ a, x0, x1, z0, z1 });
      }
      const h = tile.hedges ?? [];
      for (let i = 0; i < h.length; i += 6)
        if (distance({ x, z }, { ax: h[i], az: h[i + 1], bx: h[i + 2], bz: h[i + 3] }) < LOOK) for (let k = 0; k < 6; k++) found.hedges.push(h[i + k]);
    }
    return found;
  };
  return {
    lot: p => lotAt(around(p)?.areas.filter(b => p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1).map(b => b.a) ?? [], p),
    hedged: p => hedgeNear(around(p)?.hedges ?? [], p),
  };
}

/** Vozovky i pěší cesty v okolí. */
function waysNear(graph: RoadGraph, at: Point, reach: number): Way[] {
  const { d } = graph, out: Way[] = [];
  for (const e of graph.edgesNear(at.x, at.z, reach)) {
    const way = d.edges.way[e], road = !!(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B));
    const kind = !road ? 'foot' as const : d.ways.cls[way] === SERVICE ? 'service' as const : 'street' as const;
    const flags = kind === 'street' ? d.ways.flags[way] : 0, width = SIDEWALK_W[ROAD_CLASSES[d.ways.cls[way]].replace('_link', '')] ?? SIDEWALK_MIN_W;
    const walk = [flags & WAY.SIDEWALK_L ? width : 0, flags & WAY.SIDEWALK_R ? width : 0] as const;
    graph.forEachSeg(e, (ax, az, bx, bz) => out.push({ walk, ax, az, bx, bz, clear: kind === 'street' ? d.ways.w[way] / 2 + 0.3 : kind === 'service' ? Math.min(d.ways.w[way] / 2, 1.8) : 0.9, kind }));
  }
  return out;
}

export function stationSpot(site: { door: readonly [number, number]; drive: Point }, body: Body, graph: RoadGraph,
  ground: Ground & { inside(x: number, z: number, y: number): boolean }, slots: readonly StationSpot[], free: (p: Point) => boolean,
  /** kolem bodu nevede tramvajová kolej ani živý plot */ offTracks: (p: Point) => boolean, lot: Lot): StationSpot | null {
  const door = { x: site.door[0], z: site.door[1] }, walls = clearOfWalls({ length: body.length + 0.6, width: body.width + 0.6 }, ground);
  const quiet = clearOfCrossings(graph, site.drive, body, FAR);
  const parks = (p: StationSpot) => free(p) && quiet({ ...p, heading: p.h }) && walls({ ...p, heading: p.h });
  const ways = waysNear(graph, door, YARD + WAY_OUT);
  const openRear = (p: StationSpot) => body.length < LONG_BODY || !rearBlocked(p.x, p.z, p.h, body.length, (x, z) => ground.inside(x, z, ground.groundAt(x, z).y + 0.5) || ground.resolve(x, z, 0.3, ground.groundAt(x, z).y, 1.6).hit);
  const yard = yardSpots(door, site.drive, body, ways, ground, walls, parks, offTracks, lot, slots, openRear);
  // vchod může být dál od vjezdu než ulice před ním
  const range = (p: Point) => Math.hypot(p.x - door.x, p.z - door.z), drive = (p: Point) => Math.hypot(p.x - site.drive.x, p.z - site.drive.z);
  const near = slots.filter(p => Math.min(range(p), drive(p)) < FAR).sort((a, b) => range(a) - range(b));
  const pick = (rear: boolean) => yard(false, rear) ?? near.find(p => range(p) < KERB && parks(p) && (!rear || openRear(p)))
    ?? yard(true, rear) ?? near.find(p => range(p) < NEAR && parks(p) && (!rear || openRear(p))) ?? near.find(p => parks(p) && (!rear || openRear(p)));
  const base = pick(false) ?? near.find(free) ?? null;
  if (!base || body.length < LONG_BODY || openRear(base)) return base;
  const offWalk = yard(false, false) ?? near.find(p => range(p) < KERB && parks(p));
  const alt = offWalk ? (yard(false, true) ?? near.find(p => range(p) < KERB && parks(p) && openRear(p))) : pick(true);
  if (!alt) return base;
  // volná záď nesmí vůz postavit přes chodník ani ho otočit podél ulice, když se vejde čelem
  if (facesRoad(base, ways) && !facesRoad(alt, ways)) return base;
  return alt;
}

/** Stojí vůz čelem k nejbližší vozovce, odkud vyjede rovně? */
function facesRoad(p: StationSpot, ways: readonly Way[]): boolean {
  let road: Way | null = null, best = WAY_OUT;
  for (const w of ways) {
    if (w.kind === 'foot') continue;
    const d = distance(p, w);
    if (d < best) { best = d; road = w; }
  }
  if (!road) return false;
  const along = Math.atan2(road.bx - road.ax, road.bz - road.az), side = (p.x - road.ax) * Math.cos(along) - (p.z - road.az) * Math.sin(along);
  const face = along + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
  let d = p.h - face;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) < 0.35;
}

/** Místo na ploše u vrat. Co nezávisí na chodníku, se pro každé místo počítá jen jednou, i když se hledá podruhé. */
interface YardPlace { /** cesty, na které vůz odsud může dosáhnout */ near: Way[]; y: number; along: number; face: number; fits: Map<number, boolean>; out?: boolean }

/** Hledání stání na ploše u vrat; `overWalk`: smí vůz stát i přes chodník? */
function yardSpots(door: Point, drive: Point, body: Body, ways: readonly Way[], ground: Ground, walls: (p: Point & { heading: number }) => boolean,
  parks: (p: StationSpot) => boolean, offTracks: (p: Point) => boolean, lot: Lot, parked: readonly Point[], openRear: (p: StationSpot) => boolean): (overWalk: boolean, rear: boolean) => StationSpot | null {
  const cars = parked.filter(p => Math.hypot(p.x - door.x, p.z - door.z) < YARD + WAY_OUT);
  const level = ground.groundAt(drive.x, drive.z).y, roads = ways.filter(w => w.kind !== 'foot'), streets = ways.filter(w => w.kind === 'street');
  const reach = Math.hypot(body.length, body.width) / 2 + 0.01;
  const spots: (Point & { d: number; rank: number; place?: YardPlace | null })[] = [];
  for (let i = -YARD; i <= YARD; i += 2) for (let k = -YARD; k <= YARD; k += 2) {
    const d = Math.hypot(i, k);
    if (d <= 4 || d > YARD) continue;
    const p = { x: door.x + i, z: door.z + k }, on = lot(p);
    if (on !== 'green') spots.push({ ...p, d, rank: on === 'parking' ? d - PARKING_BONUS : d });
  }
  spots.sort((a, b) => a.rank - b.rank);
  const outline = (p: Point, h: number): Point[] => {
    const sx = Math.sin(h), sz = Math.cos(h), out: Point[] = [];
    for (const u of [-0.5, 0, 0.5]) for (const v of [-0.5, -0.25, 0, 0.25, 0.5])
      out.push({ x: p.x + sz * u * body.width + sx * v * body.length, z: p.z - sx * u * body.width + sz * v * body.length });
    return out;
  };
  const placeAt = (p: Point & { d: number }): YardPlace | null => {
    // nejbližší vozovka určí směr: čelem k ní, nebo podél ní
    let road: Way | null = null, best = WAY_OUT;
    for (const w of roads) { const d = distance(p, w); if (d < best) { best = d; road = w; } }
    if (!road || best < road.clear + body.width / 2) return null;
    if (cars.some(c => Math.hypot(c.x - p.x, c.z - p.z) < body.length / 2 + 1.5)) return null;
    const { y, water } = ground.groundAt(p.x, p.z);
    if (water || Math.abs(y - level) > 1.5) return null;
    // u vrat, ne za ulicí ani na dělicím pásu
    const middle = { x: (door.x + p.x) / 2, z: (door.z + p.z) / 2 }, between = Array.from({ length: Math.ceil(p.d) }, (_, i) => ({ x: door.x + (p.x - door.x) * i / p.d, z: door.z + (p.z - door.z) * i / p.d }));
    if (streets.some(w => distance(middle, w) < p.d / 2 + w.clear && between.some(q => distance(q, w) < w.clear))) return null;
    if (!offTracks(p) || between.some(q => !offTracks(q))) return null;
    const along = Math.atan2(road.bx - road.ax, road.bz - road.az), side = (p.x - road.ax) * Math.cos(along) - (p.z - road.az) * Math.sin(along);
    // čelem k vozovce, tedy proti straně, na které plocha leží
    const face = along + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    return { near: ways.filter(w => distance(p, w) < reach + w.clear + Math.max(...w.walk)), y, along, face, fits: new Map() };
  };
  /** Stojí tu vůz na rovném, mimo cesty, koleje, zeleň, zdi a stání? Chodník se posuzuje zvlášť. */
  const fits = (p: Point, place: YardPlace, h: number, points: readonly Point[]): boolean => {
    let ok = place.fits.get(h);
    if (ok === undefined) place.fits.set(h, ok = !points.some(q => place.near.some(w => distance(q, w) < w.clear))
      && !points.some(q => Math.abs(ground.groundAt(q.x, q.z).y - place.y) > 0.5 || lot(q) === 'green' || !offTracks(q)) && parks({ x: p.x, z: p.z, h }));
    return ok;
  };
  /** Vede odsud rovný výjezd až na vozovku? Podél ulice vůz vybočí přímo k ní. */
  const drivesOut = (p: Point, { face }: YardPlace): boolean => {
    const sx = Math.sin(face), sz = Math.cos(face);
    for (let s = 1; s <= WAY_OUT; s++) {
      const q = { x: p.x + sx * s, z: p.z + sz * s, heading: face };
      if (cars.some(c => Math.hypot(c.x - q.x, c.z - q.z) < 2.8)) return false;
      if (roads.some(w => distance(q, w) < w.clear)) return true;
      if (!walls(q) || !offTracks(q)) return false;
    }
    return false;
  };
  return (overWalk, rear) => {
    let found: StationSpot | null = null, cost = Infinity;
    for (const p of spots) {
      if (p.rank >= cost) break;
      const place = p.place === undefined ? p.place = placeAt(p) : p.place;
      if (!place) continue;
      for (const h of [place.face, place.along, place.along + Math.PI]) {
        const c = p.rank + (h === place.face ? 0 : FACING_BONUS);
        if (c >= cost) continue;
        const points = outline(p, h);
        if (!overWalk && points.some(q => place.near.some(w => onWalk(q, w)))) continue;
        if (!fits(p, place, h, points) || !(place.out ??= drivesOut(p, place))) continue;
        const spot = { x: p.x, z: p.z, h };
        if (rear && !openRear(spot)) continue;
        found = spot; cost = c;
      }
    }
    return found;
  };
}
