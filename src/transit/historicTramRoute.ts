import type { TransitRoute, TransitStop, TransitVariant } from '../data/types';
import { Polyline } from '../core/util';
import type { Line } from './Transit';
import {
  HISTORIC_41_RUN_SECONDS,
  HISTORIC_41_STOPS,
} from './historicTramSchedule';
import { HISTORIC_41_OSM_CONNECTORS } from './historicTramOsm';

const DIRECT: Readonly<Record<number, readonly [short: string, dir: 0 | 1]>> = {
  1: ['23', 0], 2: ['22', 0],
  4: ['8', 0], 5: ['26', 0], 6: ['26', 0], 7: ['17', 0], 8: ['17', 0],
  11: ['17', 1], 12: ['93', 0], 13: ['12', 0], 14: ['5', 1], 15: ['5', 1],
  16: ['5', 1], 17: ['8', 1], 18: ['8', 1], 19: ['15', 1], 20: ['17', 1],
  22: ['23', 1], 23: ['23', 1], 24: ['22', 1],
};

const MAX_CONNECTOR_GAP = 4;
const DISTANCE_EPSILON = 0.05;
const pointDistance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function directSegment(lines: readonly Line[], index: number): number[] | null {
  const hint = DIRECT[index];
  if (!hint) return null;
  const [short, dir] = hint;
  const line = lines.find(candidate => candidate.route.mode === 'tram' && candidate.route.short === short && candidate.variant.dir === dir);
  if (!line) throw new Error(`Historická linka 41: chybí kolejová trasa ${short}/${dir}`);

  const from = HISTORIC_41_STOPS[index].name;
  const to = HISTORIC_41_STOPS[index + 1].name;
  const candidates: { start: number; end: number; points: number[] }[] = [];
  for (let i = 0; i < line.variant.stops.length; i++) {
    if (line.variant.stops[i].name !== from) continue;
    for (let j = i + 1; j < line.variant.stops.length; j++) {
      if (line.variant.stops[j].name !== to || line.stopS[j] <= line.stopS[i]) continue;
      candidates.push({ start: line.stopS[i], end: line.stopS[j], points: slice(line.track, line.stopS[i], line.stopS[j]) });
    }
  }
  candidates.sort((a, b) => a.end - a.start - (b.end - b.start));
  return candidates[0]?.points ?? null;
}

/** Cuts a section from a rendered track while preserving all geometry bends. */
function slice(line: Polyline, from: number, to: number): number[] {
  const pts = [line.sample(from)[0], line.sample(from)[1]];
  for (let i = 1; i < line.cum.length - 1; i++) {
    if (line.cum[i] > from + DISTANCE_EPSILON && line.cum[i] < to - DISTANCE_EPSILON)
      pts.push(line.pts[i * 2], line.pts[i * 2 + 1]);
  }
  const end = line.sample(to);
  pts.push(end[0], end[1]);
  return pts;
}

function pairs(flat: readonly number[]): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  return points;
}

/** Adds a section without duplicate vertices; its first point must meet the current track. */
function append(points: [number, number][], piece: readonly [number, number][]): void {
  if (!piece.length) throw new Error('Historická linka 41: prázdný kolejový úsek');
  if (points.length && pointDistance(points.at(-1)!, piece[0]) > MAX_CONNECTOR_GAP) {
    const gap = pointDistance(points.at(-1)!, piece[0]);
    throw new Error(`Historická linka 41: kolejové úseky na sebe nenavazují (${gap.toFixed(1)} m)`);
  }
  for (let i = 0; i < piece.length; i++) {
    const p = piece[i];
    if (i === 0 && points.length) continue;
    if (points.length && pointDistance(points.at(-1)!, p) <= DISTANCE_EPSILON) continue;
    points.push([p[0], p[1]]);
  }
}

function routeStart(lines: readonly Line[]): { line: Line; distance: number; point: [number, number] } {
  const line = lines.find(candidate => candidate.route.mode === 'tram' && candidate.route.short === '1' && candidate.variant.dir === 0);
  const index = line?.variant.stops.findIndex(stop => stop.name === 'Vozovna Střešovice') ?? -1;
  if (!line || index < 0) throw new Error('Historická linka 41: v kolejovém grafu chybí Vozovna Střešovice');
  const distance = line.stopS[index];
  const [x, z] = line.track.sample(distance);
  return { line, distance, point: [x, z] };
}

/**
 * Builds the seasonal route 41 from shared GTFS track sections and the small OSM-only connectors in
 * historicTramOsm.ts. Missing links use OSM; shared streets keep the same curves as year-round services.
 */
export function buildHistoric41Line(lines: readonly Line[]): Line {
  const { line: startLine, distance: startDistance, point: start } = routeStart(lines);
  const legs = Array.from({ length: HISTORIC_41_STOPS.length - 1 }, (_, i) => directSegment(lines, i));
  // Extend the track before the first stop so the motor car and trailer fit when the doors open.
  const leadIn = slice(startLine.track, Math.max(0, startDistance - 22), startDistance);
  const points = pairs(leadIn);
  const stopS = [new Polyline(leadIn).length];
  let length = 0;
  let current: [number, number] = start;

  for (let i = 0; i < legs.length; i++) {
    const direct = legs[i];
    const rawConnector = HISTORIC_41_OSM_CONNECTORS[i];
    if (direct) {
      const directStart: [number, number] = [direct[0], direct[1]];
      if (pointDistance(current, directStart) > MAX_CONNECTOR_GAP) {
        if (!rawConnector) throw new Error(`Historická linka 41: pro návaznost na zastávce ${i} chybí OSM kolej`);
        const connector = pairs(rawConnector);
        const gap = pointDistance(current, connector[0]);
        if (gap > MAX_CONNECTOR_GAP) throw new Error(`Historická linka 41: OSM kolej u zastávky ${i} začíná ${gap.toFixed(1)} m od koleje PID`);
        connector[0] = current;
        if (pointDistance(connector.at(-1)!, directStart) > MAX_CONNECTOR_GAP)
          throw new Error(`Historická linka 41: OSM kolej u zastávky ${i} míjí navazující směr`);
        connector[connector.length - 1] = directStart;
        append(points, connector);
        current = points.at(-1)!;
      }
      const directPath = pairs(direct);
      if (pointDistance(current, directPath[0]) > DISTANCE_EPSILON) directPath[0] = current;
      append(points, directPath);
    } else {
      if (!rawConnector) throw new Error(`Historická linka 41: chybí OSM kolejový úsek ${i}`);
      const connector = pairs(rawConnector);
      const gap = pointDistance(current, connector[0]);
      if (gap > MAX_CONNECTOR_GAP) throw new Error(`Historická linka 41: OSM kolejový úsek ${i} začíná ${gap.toFixed(1)} m od předchozí koleje`);
      connector[0] = current;

      let target: [number, number];
      if (i === 9) target = [459.7729227886897, -1923.769153338854]; // OSM stop 6396486662
      else if (i === 10) target = [legs[i + 1]![0], legs[i + 1]![1]];
      else if (i === 0) target = [legs[i + 1]![0], legs[i + 1]![1]];
      else if (i === 3) target = [legs[i + 1]![0], legs[i + 1]![1]];
      else if (i === 21) target = [legs[i + 1]![0], legs[i + 1]![1]];
      else if (i === 25) target = start;
      else throw new Error(`Historická linka 41: neznámý OSM úsek ${i}`);
      if (pointDistance(connector.at(-1)!, target) > MAX_CONNECTOR_GAP)
        throw new Error(`Historická linka 41: OSM kolejový úsek ${i} končí mimo navazující zastávku`);
      connector[connector.length - 1] = target;
      append(points, connector);
    }

    current = points.at(-1)!;
    const segment = new Polyline(points.flat());
    length = segment.length;
    stopS.push(length);
  }

  const track = new Polyline(points.flat());
  const stops: TransitStop[] = HISTORIC_41_STOPS.map((stop, i) => {
    const [x, z] = track.sample(stopS[i]);
    return { id: `41-${i}`, name: stop.name, s: stopS[i], x, z, t: stop.runMinute * 60 };
  });
  const variant: TransitVariant = {
    dir: 0,
    headsign: 'Vozovna Střešovice',
    shape: [...track.pts],
    length: track.length,
    stops,
    headwaySec: 90 * 60,
    runSec: HISTORIC_41_RUN_SECONDS,
  };
  const route: TransitRoute = {
    id: 'historic-41', short: '41', long: 'Historická linka', mode: 'tram',
    color: '#84242a', textColor: '#f4e7d0', variants: [variant], synthetic: true,
  };
  return { route, variant, poly: track, track, stopS, historic: true };
}
