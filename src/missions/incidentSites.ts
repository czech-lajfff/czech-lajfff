import { mulberry32 } from '../core/util';
import { EDGE, NODE, WAY } from '../data/roadCodec.mjs';
import type { EdgePos, RoadGraph } from '../roads/RoadGraph';
import { parkingBodiesOverlap } from '../vehicles/parkingBodies';
import type { Point } from './MissionRunner';
import hydrants from './hydrants.json';

/** Smyšlené místo události na skutečné ulici: bod vozovky, směr hrany a délka příjezdu po silnici. */
export interface IncidentSite extends Point {
  readonly edge: number;
  /** směr hrany, atan2(dx, dz) */
  readonly heading: number;
  readonly street: string;
  readonly width: number;
  readonly meters: number;
}

/** Klidnější pojmenované ulice, kde může složka zastavit; ne tunely, mosty, magistrály ani kolejový pás. */
const CLASSES = new Set(['tertiary', 'unclassified', 'residential', 'living_street']);
const MIN_EDGE = 24;
const SNAP = 220;
const ATTEMPTS = 60;
/** nejvýš tolik hledání trasy na jednu výzvu (jedno trvá 5–15 ms) */
const MAX_ROUTES = 6;
const START_SNAP = 60;
/** z pěší zóny (Staroměstské náměstí) je k nejbližší silnici dál */
const START_FAR = 300;
const MAX_STARTS = 5;

/** Krátké úseky celé v domě nebo v průjezdu (cesty OSM: Letenská, Na Slatince): auto ani kontejner se tam nevejdou. Seznam ověřuje fireSpots.test.ts.
 * Cesta 998180850 (nábřeží Edvarda Beneše u Čechova mostu) stoupá po rampě na mostovku a příznak mostu nemá: `Collision.streetAt` by tu vrátil terén pod ní. */
const COVERED = new Set([27629359, 460312988, 998180850]);

export function eligible(graph: RoadGraph, edge: number): boolean {
  const { d } = graph, way = d.edges.way[edge];
  return !COVERED.has(d.ways.id[way]) && d.edges.len[edge] >= MIN_EDGE && !d.tunnels?.has(edge) && !(d.edges.flags[edge] & EDGE.BRIDGE) &&
    !(d.ways.flags[way] & (WAY.BRIDGE | WAY.TRAM | WAY.ROUNDABOUT)) && CLASSES.has(graph.className(edge)) &&
    !!graph.nameOf(edge);
}

/** Stejný graf, výchozí bod a semínko dají stejné místo. Když nic nevyhoví, vrátí null a nabídka nevznikne. */
export function pickIncident(graph: RoadGraph, from: Point, seed: number,
  range: { min: number; max: number }, avoid?: (p: Point) => boolean): IncidentSite | null {
  const rand = mulberry32(seed >>> 0);
  // Nejbližší hrana může být jednosměrka, ze které se nikam nedojede (příjezd k nemocnici v Motole); pak se zkusí další.
  const starts: EdgePos[] = [];
  for (let at; starts.length < MAX_STARTS && (at = graph.nearest(from.x, from.z, 'car', START_SNAP, e => !starts.some(p => p.edge === e)));) starts.push(at);
  if (!starts.length) {
    const far = graph.nearest(from.x, from.z, 'car', START_FAR);
    if (!far) return null;
    starts.push(far);
  }
  let start: EdgePos | null = null, probes = 0;
  let routes = 0;
  for (let i = 0; i < ATTEMPTS && routes < MAX_ROUTES; i++) {
    // Vzdušná vzdálenost je kratší než silniční, proto vnější mez rovnou zkrátíme.
    const angle = rand() * Math.PI * 2, along = 0.3 + rand() * 0.4;
    const radius = Math.sqrt((range.min * 0.6) ** 2 + rand() * ((range.max * 0.75) ** 2 - (range.min * 0.6) ** 2));
    const near = graph.nearest(from.x + Math.sin(angle) * radius, from.z + Math.cos(angle) * radius, 'car', SNAP,
      e => eligible(graph, e));
    if (!near) continue;
    const { x, z, h } = graph.pointAt(near.edge, graph.d.edges.len[near.edge] * along);
    if (avoid?.({ x, z })) continue;
    routes++;
    const goal = graph.nearest(x, z, 'car', START_SNAP);
    let route = goal && graph.route(start ?? starts[0], goal, 'car');
    if (route) start ??= starts[0];
    else if (goal && !start && probes++ < 2) for (const other of starts.slice(1)) {
      route = graph.route(other, goal, 'car');
      if (route) { start = other; break; }
    }
    const meters = route?.length ?? 0;
    if (meters < range.min || meters > range.max) continue;
    return { x, z, edge: near.edge, heading: h, street: graph.nameOf(near.edge)!, width: graph.d.ways.w[graph.d.edges.way[near.edge]], meters };
  }
  return null;
}

/** Nejbližší cíl podle délky silniční trasy; vzdušnou vzdálenost používá jen k omezení počtu tras. */
export function nearestByRoad<T extends Point>(graph: RoadGraph, from: Point, sites: readonly T[], limit = 3): { site: T; meters: number } | null {
  const air = (p: T) => Math.hypot(p.x - from.x, p.z - from.z);
  let best: { site: T; meters: number } | null = null;
  for (const site of [...sites].sort((a, b) => air(a) - air(b)).slice(0, limit)) {
    if (best && air(site) >= best.meters) break;
    const meters = graph.routeXZ(from.x, from.z, site.x, site.z, 'car', 60)?.length;
    if (meters !== undefined && (!best || meters < best.meters)) best = { site, meters };
  }
  return best;
}

export interface Hydrant extends Point { readonly pillar: boolean }

/** Nejbližší skutečný hydrant (OSM), ke kterému se dá přistavit cisterna. */
export function nearestHydrant(graph: RoadGraph, from: Point, reach: number): Hydrant | null {
  const air = (h: number[]) => Math.hypot(h[0] - from.x, h[1] - from.z);
  for (const [x, z, pillar] of [...hydrants].sort((a, b) => air(a) - air(b)))
    if (graph.nearest(x, z, 'car', reach)) return { x, z, pillar: pillar === 1 };
  return null;
}

export interface Ground { groundAt(x: number, z: number): { y: number; water: boolean }; resolve(x: number, z: number, r: number, y: number, h: number): { hit: boolean } }

/**
 * Volné místo na chodníku u ulice: zkouší obě strany a posun podél vozovky, výškově nejvýš obrubník od silnice.
 * `room` udává volno kolem bodu v metrech (vzdálenost k zaparkovanému autu): stačí `enough`, jinak vyhraje nejvolnější.
 */
export function kerbSpot(site: IncidentSite, ground: Ground, clearance = 0.9, side = 1,
  room?: (p: Point) => number, enough = 0): (Point & { heading: number }) | null {
  const sx = Math.sin(site.heading), sz = Math.cos(site.heading), road = ground.groundAt(site.x, site.z).y;
  let best: (Point & { heading: number }) | null = null, most = -1;
  for (const along of [0, 3, -3, 6, -6, 9, -9, 12, -12, 15, -15, 18, -18, 21, -21, 24, -24]) for (const out of [1.5, 2.2, 1, 3]) for (const s of [side, -side]) {
    const off = (site.width / 2 + out) * s;
    const x = site.x + sx * along + sz * off, z = site.z + sz * along - sx * off, g = ground.groundAt(x, z);
    if (g.water || Math.abs(g.y - road) > 0.6 || ground.resolve(x, z, clearance, g.y, 1.8).hit) continue;
    const spot = { x, z, heading: site.heading };
    const free = room?.(spot) ?? Infinity;
    if (free >= enough) return spot;
    if (free > most) { most = free; best = spot; }
  }
  return best;
}

interface Body { readonly length: number; readonly width: number }

type Placed = Point & { heading: number };
/** Vejde se těleso na místo? Šířka ulice v datech bývá větší než mezera mezi domy. */
export type Fits = (p: Placed) => boolean;

/** Obrys tělesa po půlmetrech nesmí zasahovat do zdí, domů ani mobiliáře. */
export function clearOfWalls(body: Body, ground: Ground & { inside(x: number, z: number, y: number): boolean }): Fits {
  const us = Math.ceil(body.width / 2 / 0.5), vs = Math.ceil(body.length / 2 / 0.5);
  return ({ x, z, heading }) => {
    const sx = Math.sin(heading), sz = Math.cos(heading), y = ground.groundAt(x, z).y;
    for (let u = -us; u <= us; u++) for (let v = -vs; v <= vs; v++) {
      if (Math.abs(u) < us && Math.abs(v) < vs && (u || v)) continue;
      const a = u / us * body.width / 2, b = v / vs * body.length / 2, px = x + sz * a + sx * b, pz = z - sx * a + sz * b;
      if (ground.inside(px, pz, y + 0.5) || ground.resolve(px, pz, 0.3, y, 1.6).hit) return false;
    }
    return true;
  };
}

/** Těsně u přechodu a křižovatky se nesmí ani parkovat (5 m, § 27 zákona č. 361/2000 Sb.). */
const NO_PARKING = 5;

/** Mimo přechody a plochy křižovatek v okolí události. */
export function clearOfCrossings(graph: RoadGraph, site: Point, body: Body, reach: number): Fits {
  const { d, adjStart, adjEdge } = graph, near: { x: number; z: number; r: number }[] = [];
  for (let n = 0; n < d.nodes.x.length; n++) {
    const x = d.nodes.x[n], z = d.nodes.z[n];
    if (Math.abs(x - site.x) > reach + 20 || Math.abs(z - site.z) > reach + 20) continue;
    let roads = 0, width = 0;
    for (let k = adjStart[n]; k < adjStart[n + 1]; k++) {
      const e = adjEdge[k];
      if (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) { roads++; width = Math.max(width, d.ways.w[d.edges.way[e]]); }
    }
    if (roads >= 3 || (roads && d.nodes.flags[n] & NODE.CROSSING)) near.push({ x, z, r: body.length / 2 + Math.max(NO_PARKING, roads >= 3 ? width / 2 : 0) });
  }
  return p => !near.some(n => Math.hypot(n.x - p.x, n.z - p.z) < n.r);
}

export type StreetAxis = (along: number) => Placed | null;

/** Body osy zasažené ulice posunuté od události o metry; mimo hranu grafu (a bez hrany) null. */
export function streetAxis(graph: RoadGraph | null, site: IncidentSite): StreetAxis {
  const s = site.edge >= 0 ? graph?.nearest(site.x, site.z, 'car', 25, e => e === site.edge)?.s : undefined;
  if (!graph || s === undefined) return along => along ? null : { x: site.x, z: site.z, heading: site.heading };
  const length = graph.d.edges.len[site.edge];
  return along => {
    if (s + along < 0 || s + along > length) return null;
    const p = graph.pointAt(site.edge, s + along);
    return { x: p.x, z: p.z, heading: p.h };
  };
}

/** Místo hořícího auta: u pravého okraje co nejblíž události, kde se vejde; když nikde, zůstane v ose u události. */
export function roadSpot(site: IncidentSite, car: Body, parked: readonly (Point & Body & { heading: number })[], at: StreetAxis, reach: number, fits: Fits): Placed {
  for (let i = 0; i <= reach; i++) for (const way of i ? [1, -1] : [1]) {
    const axis = at(way * i);
    if (!axis) continue;
    const off = clearRoadOffset({ ...site, ...axis }, car, parked, fits);
    if (off || (fits(axis) && !hitsParked({ ...axis, ...car }, parked))) return { x: axis.x - Math.cos(axis.heading) * off, z: axis.z + Math.sin(axis.heading) * off, heading: axis.heading };
  }
  return site;
}

/** Posun auta od osy vozovky doprava: co nejblíž obrubníku, ale mimo zaparkovaná auta a domy; v nejhorším stojí v ose. */
export function clearRoadOffset(site: IncidentSite, car: Body, parked: readonly (Point & Body & { heading: number })[], fits: Fits = () => true): number {
  const sx = Math.sin(site.heading), sz = Math.cos(site.heading);
  for (let off = Math.max(0, site.width / 2 - 1.2); off > 0; off -= 0.25) {
    const x = site.x - sz * off, z = site.z + sx * off;
    if (!hitsParked({ x, z, heading: site.heading, ...car }, parked) && fits({ x, z, heading: site.heading })) return off;
  }
  return 0;
}

function hitsParked(car: Point & Body & { heading: number }, parked: readonly (Point & Body & { heading: number })[]): boolean {
  const sx = Math.sin(car.heading), sz = Math.cos(car.heading);
  return parked.some(p => {
    const dx = p.x - car.x, dz = p.z - car.z;
    return parkingBodiesOverlap(dx * sx + dz * sz, dx * sz - dz * sx, p.heading - car.heading,
      car.length / 2, car.width / 2, p.length / 2, p.width / 2);
  });
}

/** Nejkratší vzdálenost dvou obdélníků (0 při překryvu). */
export function bodyGap(a: Point & Body & { heading: number }, b: Point & Body & { heading: number }): number {
  const near = (box: typeof a, other: typeof a) => {
    const sx = Math.sin(box.heading), sz = Math.cos(box.heading), ox = Math.sin(other.heading), oz = Math.cos(other.heading);
    let best = Infinity;
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      const l = u * other.length / 2, w = v * other.width / 2;
      const dx = other.x + ox * l + oz * w - box.x, dz = other.z + oz * l - ox * w - box.z;
      best = Math.min(best, Math.hypot(Math.max(0, Math.abs(dx * sx + dz * sz) - box.length / 2), Math.max(0, Math.abs(dx * sz - dz * sx) - box.width / 2)));
    }
    return best;
  };
  const dx = b.x - a.x, dz = b.z - a.z, sx = Math.sin(a.heading), sz = Math.cos(a.heading);
  if (parkingBodiesOverlap(dx * sx + dz * sz, dx * sz - dz * sx, b.heading - a.heading, a.length / 2, a.width / 2, b.length / 2, b.width / 2)) return 0;
  return Math.min(near(a, b), near(b, a));
}

/**
 * Místo u obrubníku s odstupem `clearance` od zaparkovaných aut, co nejblíž události; zkouší obě strany ulice.
 * Kde obrubník podle dat leží v domě (`fits`), posune se k ose. `at` vrací bod osy ulice posunutý o metry (null mimo úsek). Když odstup nikde není, vyhraje nejvolnější místo.
 */
export function kerbGap(site: IncidentSite, body: Body, parked: readonly (Point & Body & { heading: number })[], kerb: number,
  at: StreetAxis, clearance = 3, reach = 45, fits: Fits = () => true): IncidentSite & { gap: number } {
  const edge = Math.max(0, site.width / 2 - kerb);
  let best: IncidentSite & { gap: number } = { ...site, gap: -1 };
  for (let i = 0; i <= reach; i++) for (const way of i ? [1, -1] : [1]) {
    const axis = at(way * i);
    if (!axis) continue;
    for (const turn of [0, Math.PI]) {
      const heading = axis.heading + turn;
      for (let off = edge; off >= 0; off -= 0.25) {
        const x = axis.x - Math.cos(heading) * off, z = axis.z + Math.sin(heading) * off;
        // Dál než 1,5 m od obrubníku kontejner nestojí, radši o kus dál po ulici.
        if (off < edge - 1.5) break;
        const gap = parked.reduce((least, p) => Math.min(least, bodyGap({ x, z, heading, ...body }, p)), Infinity);
        if (gap <= best.gap || !fits({ x, z, heading })) continue;
        best = { ...site, x, z, heading, gap };
        if (gap >= clearance) return best;
        break;
      }
    }
  }
  return best;
}
