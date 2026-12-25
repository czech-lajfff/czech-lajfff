import { EDGE, NODE, WAY } from '../data/roadCodec.mjs';
import { toLocal } from '../geo/proj';
import type { TransitStop } from '../data/types';
import type { TaxiStandData } from '../data/taxiStands';
import type { RoadGraph } from '../roads/RoadGraph';

export const TAXI_QUEUE_GAP = 5.8;
const TAXI_LENGTH = 4.7;
const TAXI_WIDTH = 1.82;
const SEARCH_RADIUS = 90;
const SEARCH_ALONG = 24;
const MAX_HEADING_ERROR = 0.72;
/** Poloviční délka zebry podél vozovky z RoadGeometry/Crossings a zákonných 5 m před její hranou. */
const CROSSING_ZONE = 2;
const CROSSING_FRONT_CLEARANCE = 5 + TAXI_LENGTH / 2 + CROSSING_ZONE;
// Rezerva i za zebrou: vůz nesmí opticky ani fyzicky stát na jejím okraji.
const CROSSING_REAR_CLEARANCE = CROSSING_FRONT_CLEARANCE;
const INTERSECTION_CLEARANCE = 8.5;
const TRANSIT_STOP_CLEARANCE = 14;

export interface TaxiStandSlot {
  x: number;
  z: number;
  heading: number;
  /** střed vozovky pod autem, ponechaný kvůli kontrole nebezpečí */
  roadX: number;
  roadZ: number;
  edge: number;
  s: number;
}

export interface TaxiStandLayout {
  edge: number;
  forward: boolean;
  /** staničení na hraně od uzlu a */
  anchorS: number;
  /** posun středu auta od osy vozovky k jejímu pravému okraji */
  offset: number;
  slots: TaxiStandSlot[];
}

export type TaxiSlotBlocked = (x: number, z: number, heading: number) => boolean;

interface HazardNode { x: number; z: number; crossing: boolean; junction: boolean; radius: number }
interface TramSegment { ax: number; az: number; bx: number; bz: number }
interface Projection { s: number; x: number; z: number; heading: number; dist: number }

const angleDiff = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function projectEdge(graph: RoadGraph, edge: number, x: number, z: number): Projection {
  let best: Projection = { s: 0, x: 0, z: 0, heading: 0, dist: Infinity };
  graph.forEachSeg(edge, (ax, az, bx, bz, s0) => {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
    const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
    const px = ax + dx * t, pz = az + dz * t, dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) best = { s: s0 + Math.sqrt(len2) * t, x: px, z: pz, heading: Math.atan2(dx, dz), dist };
  });
  return best;
}

function pointOnEdge(graph: RoadGraph, edge: number, s: number, forward: boolean): { x: number; z: number; heading: number } {
  const d = graph.d;
  const p = graph.pointAt(edge, forward ? s : d.edges.len[edge] - s);
  return { x: p.x, z: p.z, heading: p.h + (forward ? 0 : Math.PI) };
}

function pointSegmentDistance(x: number, z: number, s: TramSegment): number {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
  const t = l2 > 1e-8 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2)) : 0;
  return Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t));
}

/**
 * Z OSM uzlu stanoviště vybere nejbližší vhodný úsek silničního grafu, který je sjízdný v daném směru. Místa
 * rozloží podél jeho skutečné lomené čáry, po pravé straně vozovky. Fronta se za hranou nepřelévá do křižovatky,
 * přes přechod, koleje, zastávku MHD ani do stavebního půdorysu; vrací jen počet bezpečných stání.
 */
export function deriveTaxiStandLayout(
  stand: TaxiStandData,
  graph: RoadGraph,
  transitStops: readonly Pick<TransitStop, 'x' | 'z'>[] = [],
  blocked: TaxiSlotBlocked = () => false,
): TaxiStandLayout | null {
  const [x0, z0] = toLocal(stand.lat, stand.lon);
  const d = graph.d;
  const searchNodes = new Set<number>();
  const nearbyEdges = graph.edgesNear(x0, z0, SEARCH_RADIUS + 15);
  for (const e of nearbyEdges) { searchNodes.add(d.edges.a[e]); searchNodes.add(d.edges.b[e]); }
  const nodes: HazardNode[] = [];
  for (const n of searchNodes) {
    if (Math.hypot(d.nodes.x[n] - x0, d.nodes.z[n] - z0) > SEARCH_RADIUS + 15) continue;
    const crossing = !!(d.nodes.flags[n] & NODE.CROSSING);
    const junction = graph.carDegree[n] >= 3;
    if (crossing || junction) nodes.push({
      x: d.nodes.x[n], z: d.nodes.z[n], crossing, junction,
      radius: junction ? Math.max(INTERSECTION_CLEARANCE, graph.nodeWidth[n] / 2 + TAXI_LENGTH / 2) : 0,
    });
  }
  const tramSegments: TramSegment[] = [];
  for (const e of nearbyEdges) {
    if (!(d.ways.flags[d.edges.way[e]] & WAY.TRAM)) continue;
    graph.forEachSeg(e, (ax, az, bx, bz) => tramSegments.push({ ax, az, bx, bz }));
  }

  const wanted = Math.max(1, stand.queueAhead + 1);
  let best: { layout: TaxiStandLayout; score: number } | null = null;
  for (const edge of nearbyEdges) {
    const way = d.edges.way[edge], flags = d.edges.flags[edge], wayFlags = d.ways.flags[way];
    if (!(flags & (EDGE.CAR_F | EDGE.CAR_B)) || wayFlags & WAY.TRAM || d.edges.a[edge] === d.edges.b[edge]) continue;
    const proj = projectEdge(graph, edge, x0, z0);
    if (proj.dist > SEARCH_RADIUS) continue;
    const directions = [
      ...(flags & EDGE.CAR_F ? [true] : []),
      ...(flags & EDGE.CAR_B ? [false] : []),
    ];
    for (const forward of directions) {
      const trafficHeading = proj.heading + (forward ? 0 : Math.PI);
      if (angleDiff(trafficHeading, stand.heading) > MAX_HEADING_ERROR) continue;
      const len = d.edges.len[edge];
      const lo = Math.max(TAXI_LENGTH / 2 + 0.2, proj.s - SEARCH_ALONG);
      const hi = Math.min(len - TAXI_LENGTH / 2 - 0.2, proj.s + SEARCH_ALONG);
      for (let anchorS = lo; anchorS <= hi; anchorS += 1) {
        const slots: TaxiStandSlot[] = [];
        const offset = Math.max(0, d.ways.w[way] / 2 - TAXI_WIDTH / 2 - 0.15);
        for (let i = 0; i < wanted; i++) {
          const s = anchorS + (forward ? -i : i) * TAXI_QUEUE_GAP;
          if (s < TAXI_LENGTH / 2 || s > len - TAXI_LENGTH / 2) break;
          const road = pointOnEdge(graph, edge, s, forward);
          if (angleDiff(road.heading, stand.heading) > MAX_HEADING_ERROR) break;
          const rightX = Math.cos(road.heading), rightZ = -Math.sin(road.heading);
          const px = road.x + rightX * offset, pz = road.z + rightZ * offset;
          let safe = true;
          for (const node of nodes) {
            const dx = node.x - road.x, dz = node.z - road.z;
            const along = dx * Math.sin(road.heading) + dz * Math.cos(road.heading);
            const across = Math.abs(dx * rightX + dz * rightZ);
            if (node.junction && Math.hypot(dx, dz) < node.radius) { safe = false; break; }
            // Stání blokujeme jen před přechodem a tam, kde auto jeho plochu skutečně protíná.
            if (node.crossing && across < d.ways.w[way] / 2 + 1 && along > -CROSSING_REAR_CLEARANCE && along < CROSSING_FRONT_CLEARANCE) {
              safe = false; break;
            }
          }
          if (!safe || transitStops.some((stop) => Math.hypot(stop.x - px, stop.z - pz) < TRANSIT_STOP_CLEARANCE)) break;
          if (tramSegments.some((seg) => pointSegmentDistance(px, pz, seg) < TAXI_WIDTH / 2 + 0.35)) break;
          if (blocked(px, pz, road.heading)) break;
          slots.push({ x: px, z: pz, heading: road.heading, roadX: road.x, roadZ: road.z, edge, s });
        }
        if (!slots.length) continue;
        const first = slots[0];
        const nodeDistance = Math.hypot(first.x - x0, first.z - z0);
        const shortage = wanted - slots.length;
        const score = nodeDistance + shortage * TAXI_QUEUE_GAP * 0.72 + angleDiff(first.heading, stand.heading) * 2;
        if (!best || score < best.score) best = { layout: { edge, forward, anchorS, offset, slots }, score };
      }
    }
  }
  return best?.layout ?? null;
}

/** Místa, která smějí obsadit čekající vozy mimo první/aktivní stanovištní taxi. */
export function taxiStandQueueCapacity(layout: TaxiStandLayout | null): number {
  return layout ? Math.max(0, layout.slots.length - 1) : 0;
}

/** Trasa, po které první vůz plynule vyjede ze stanoviště do běžného provozu. */
export function taxiDeparturePath(layout: TaxiStandLayout, graph: RoadGraph, distance = 520, startS = layout.anchorS): { x: number; z: number; heading: number }[] {
  const d = graph.d, points: { x: number; z: number; heading: number }[] = [];
  const used = new Set<number>();
  let edge = layout.edge, forward = layout.forward, s = startS, total = 0;
  const first = pointOnEdge(graph, edge, s, forward);
  let lastHeading = first.heading;
  const add = (at: number, alongForward: boolean) => {
    const raw = pointOnEdge(graph, edge, at, alongForward);
    const way = d.edges.way[edge], offset = Math.max(0, d.ways.w[way] / 2 - TAXI_WIDTH / 2 - 0.15);
    const x = raw.x + Math.cos(raw.heading) * offset, z = raw.z - Math.sin(raw.heading) * offset;
    if (points.length) total += Math.hypot(x - points[points.length - 1].x, z - points[points.length - 1].z);
    if (!points.length || Math.hypot(x - points[points.length - 1].x, z - points[points.length - 1].z) > 0.05) {
      points.push({ x, z, heading: raw.heading });
    }
    lastHeading = raw.heading;
  };

  for (let hop = 0; hop < 40 && total < distance; hop++) {
    used.add(edge);
    const len = d.edges.len[edge];
    const start = forward ? s : len - s;
    const end = forward ? len : 0;
    const dir = end >= start ? 1 : -1;
    let at = start;
    add(s, forward);
    while ((dir > 0 ? at < end : at > end) && total < distance) {
      at = dir > 0 ? Math.min(end, at + 2) : Math.max(end, at - 2);
      add(forward ? at : len - at, forward);
    }
    if (total >= distance) break;

    const node = forward ? d.edges.b[edge] : d.edges.a[edge];
    let next: { edge: number; forward: boolean; score: number } | null = null;
    for (let i = graph.adjStart[node]; i < graph.adjStart[node + 1]; i++) {
      const e = graph.adjEdge[i];
      if (used.has(e) || e === edge || !(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) || d.ways.flags[d.edges.way[e]] & WAY.TRAM) continue;
      const ef = d.edges.flags[e];
      const dirs = [
        ...(d.edges.a[e] === node && ef & EDGE.CAR_F ? [true] : []),
        ...(d.edges.b[e] === node && ef & EDGE.CAR_B ? [false] : []),
      ];
      for (const f of dirs) {
        const p = pointOnEdge(graph, e, f ? 0 : d.edges.len[e], f);
        const diff = angleDiff(lastHeading, p.heading);
        if (diff > Math.PI * 0.72) continue;
        const score = diff;
        if (!next || score < next.score) next = { edge: e, forward: f, score };
      }
    }
    if (!next) break;
    edge = next.edge; forward = next.forward; s = forward ? 0 : d.edges.len[edge];
  }
  return points;
}
