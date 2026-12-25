import type { Point } from '../missions/MissionRunner';
import { smoothstep, distance2D } from '../core/util';

export type WasteKind = 'paper' | 'plastic' | 'glass';
const BIN_LIFT_MAX_ANGLE = 2.45;
const BIN_LID_OPEN_START = 0.35;
const BIN_LID_MAX_ANGLE = 1.9;
export const BIN_LIFT_SECONDS = 4;
const BIN_HOLD_SECONDS = 2;
export const BIN_LOWER_SECONDS = 4;
export const BIN_TIP_SECONDS = BIN_LIFT_SECONDS + BIN_HOLD_SECONDS + BIN_LOWER_SECONDS;

export type BinLiftMotion =
  | { phase: 'cycle'; elapsed: number }
  | { phase: 'lower'; elapsed: number; startAngle: number; emptied: boolean };

export interface BinLiftPose {
  binAngle: number;
  crossbarAngle: number;
  lidAngle: number;
}
export interface WasteStop<P extends Point = Point> extends Point {
  drive: P;
  id: string;
}
// Modelový obvod: dny se ve skutečnosti liší podle smlouvy konkrétního stanoviště.
export function collectionKind(day: number): WasteKind {
  const weekday = (((day + 3) % 7) + 7) % 7; // pondělí = 0
  if (weekday === 3 && Math.floor((day + 3) / 7) % 4 === 0) return 'glass';
  return weekday === 0 || weekday === 2 || weekday === 4 ? 'paper' : 'plastic';
}
/** The passive lid opens under gravity instead of rotating rigidly with the bin. */
export function binLidAngle(liftAngle: number): number {
  if (!Number.isFinite(liftAngle)) return 0;
  const progress = Math.max(0, Math.min(1, (liftAngle - BIN_LID_OPEN_START) / (BIN_LIFT_MAX_ANGLE - BIN_LID_OPEN_START)));
  return BIN_LID_MAX_ANGLE * progress;
}

/** Obsah vypadne až během výdrže dnem vzhůru; dřívější puštění nádobu vrátí plnou. */
export const binEmptied = (cycleSeconds: number) => cycleSeconds >= BIN_LIFT_SECONDS + BIN_HOLD_SECONDS;

/** Full lift, short hold, and lower cycle measured from the first held frame. */
export function binLiftAngle(elapsedSeconds: number): number {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return 0;
  if (elapsedSeconds < BIN_LIFT_SECONDS)
    return BIN_LIFT_MAX_ANGLE * smoothstep(0, 1, elapsedSeconds / BIN_LIFT_SECONDS);
  if (elapsedSeconds < BIN_LIFT_SECONDS + BIN_HOLD_SECONDS) return BIN_LIFT_MAX_ANGLE;
  if (elapsedSeconds < BIN_TIP_SECONDS)
    return BIN_LIFT_MAX_ANGLE * (1 - smoothstep(0, 1, (elapsedSeconds - BIN_LIFT_SECONDS - BIN_HOLD_SECONDS) / BIN_LOWER_SECONDS));
  return 0;
}

/** Lower from the current angle after release; duration scales with the remaining travel. */
export function binLowerAngle(startAngle: number, elapsedSeconds: number): number {
  if (!Number.isFinite(startAngle) || startAngle <= 0) return 0;
  const start = Math.min(BIN_LIFT_MAX_ANGLE, startAngle);
  if (Number.isNaN(elapsedSeconds) || elapsedSeconds <= 0) return start;
  if (!Number.isFinite(elapsedSeconds)) return 0;
  const duration = BIN_LOWER_SECONDS * start / BIN_LIFT_MAX_ANGLE;
  return start * (1 - smoothstep(0, 1, elapsedSeconds / duration));
}

/** Pure angles for the bin, shared crossbar and gravity-opened lid. */
export function binLiftPose(motion: BinLiftMotion): BinLiftPose {
  const angle = motion.phase === 'cycle'
    ? binLiftAngle(motion.elapsed)
    : binLowerAngle(motion.startAngle, motion.elapsed);
  const lidAngle = binLidAngle(angle);
  return { binAngle: angle, crossbarAngle: angle, lidAngle: lidAngle === 0 ? 0 : -lidAngle };
}
export const HOURLY_RATE = 140;
export const SHIFT_SECONDS = 9 * 3600;
export const hourlyPay = (seconds: number) => Math.round((HOURLY_RATE * Math.min(SHIFT_SECONDS, Math.max(0, seconds))) / 3600);

export interface WasteShiftMeasures {
  planned: number;
  emptied: number;
  returned: number;
  tramBlockedSeconds: number;
  reversingScratches: number;
  elapsedSeconds: number;
  deadlineSeconds: number;
}

export interface WasteShiftReview {
  planned: number;
  emptied: number;
  returned: number;
  missed: number;
  unreturned: number;
  tramBlockedSeconds: number;
  reversingScratches: number;
  onTime: boolean;
  stars: number;
}

const whole = (n: number, min: number, max: number) => Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : min;
const seconds = (n: number) => Number.isFinite(n) ? Math.max(0, n) : 0;

/** Hodnotí skutečně dokončené úkony; hranicí času je devítihodinový model směny. */
export function reviewWasteShift(m: WasteShiftMeasures): WasteShiftReview {
  const planned = whole(m.planned, 0, 10_000);
  const emptied = whole(m.emptied, 0, planned);
  const returned = whole(m.returned, 0, emptied);
  const tramBlockedSeconds = seconds(m.tramBlockedSeconds);
  const reversingScratches = whole(m.reversingScratches, 0, 10_000);
  const onTime = Number.isFinite(m.deadlineSeconds) && m.deadlineSeconds > 0
    ? seconds(m.elapsedSeconds) < m.deadlineSeconds
    : true;
  const missed = planned - emptied;
  const unreturned = emptied - returned;
  const losses = Math.min(2, missed) + Math.min(2, unreturned) + Number(tramBlockedSeconds >= 1) +
    Math.min(2, reversingScratches) + Number(!onTime);
  return { planned, emptied, returned, missed, unreturned, tramBlockedSeconds, reversingScratches, onTime, stars: Math.max(1, 5 - losses) };
}

export interface WasteBody {
  x: number;
  y?: number;
  z: number;
  heading: number;
  length: number;
  width: number;
}

export interface WasteTramBody extends WasteBody {
  kind: string;
  speed: number;
  dwell?: number;
}

function rectanglesOverlapOnAxis(axisX: number, axisZ: number, dx: number, dz: number,
  truckFx: number, truckFz: number, truckRx: number, truckRz: number, truckLength: number, truckWidth: number,
  tramFx: number, tramFz: number, tramRx: number, tramRz: number, tramLength: number, tramWidth: number): boolean {
  const truckRadius = Math.abs(axisX * truckFx + axisZ * truckFz) * truckLength / 2 +
    Math.abs(axisX * truckRx + axisZ * truckRz) * truckWidth / 2;
  const tramRadius = Math.abs(axisX * tramFx + axisZ * tramFz) * tramLength / 2 +
    Math.abs(axisX * tramRx + axisZ * tramRz) * tramWidth / 2;
  return Math.abs(dx * axisX + dz * axisZ) <= truckRadius + tramRadius + 0.25;
}

/** Souprava blokovaná stojícím svozovým vozem: obdélníky karoserií se skutečně překrývají. */
export function tramBlockedByWasteTruck(truck: WasteBody, trams: readonly WasteTramBody[], truckSpeed: number): boolean {
  if (!Number.isFinite(truckSpeed) || Math.abs(truckSpeed) >= 0.3) return false;
  const truckFx = Math.sin(truck.heading), truckFz = Math.cos(truck.heading);
  const truckRx = Math.cos(truck.heading), truckRz = -Math.sin(truck.heading);
  for (const tram of trams) {
    if (tram.kind !== 'tram' || !Number.isFinite(tram.speed) || Math.abs(tram.speed) >= 0.5 || (tram.dwell ?? 0) > 0.5) continue;
    if (Number.isFinite(truck.y) && Number.isFinite(tram.y) && Math.abs(truck.y! - tram.y!) >= 3) continue;
    const tramFx = Math.sin(tram.heading), tramFz = Math.cos(tram.heading);
    const tramRx = Math.cos(tram.heading), tramRz = -Math.sin(tram.heading);
    const dx = tram.x - truck.x, dz = tram.z - truck.z;
    if (rectanglesOverlapOnAxis(truckFx, truckFz, dx, dz, truckFx, truckFz, truckRx, truckRz, truck.length, truck.width,
      tramFx, tramFz, tramRx, tramRz, tram.length, tram.width) &&
      rectanglesOverlapOnAxis(truckRx, truckRz, dx, dz, truckFx, truckFz, truckRx, truckRz, truck.length, truck.width,
        tramFx, tramFz, tramRx, tramRz, tram.length, tram.width) &&
      rectanglesOverlapOnAxis(tramFx, tramFz, dx, dz, truckFx, truckFz, truckRx, truckRz, truck.length, truck.width,
        tramFx, tramFz, tramRx, tramRz, tram.length, tram.width) &&
      rectanglesOverlapOnAxis(tramRx, tramRz, dx, dz, truckFx, truckFz, truckRx, truckRz, truck.length, truck.width,
        tramFx, tramFz, tramRx, tramRz, tram.length, tram.width)) return true;
  }
  return false;
}

/** Krátký okruh: blízké kandidáty srovná skutečná délka jednosměrné trasy.
 * Osm nejbližších dosažitelných kandidátů stačí; žádné hledání v herní smyčce. */
export function wasteRoute<P extends Point>(
  start: P,
  sites: WasteStop<P>[],
  limit: number,
  length: (a: P, b: P) => number,
): WasteStop<P>[] {
  const route: WasteStop<P>[] = [];
  let at = start;
  const left = new Map(sites.map((s) => [s.id, s]));
  while (left.size && route.length < limit) {
    const dist = (s: WasteStop) => distance2D(s.drive, at);
    const candidates = [...left.values()].sort((a, b) => dist(a) - dist(b) || a.id.localeCompare(b.id));
    let best: WasteStop<P> | undefined,
      min = Infinity,
      found = 0;
    for (const s of candidates) {
      const d = length(at, s.drive);
      if (!Number.isFinite(d)) continue;
      if (d < min) {
        min = d;
        best = s;
      }
      if (++found === 8) break;
    }
    if (!best) break;
    route.push(best);
    left.delete(best.id);
    at = best.drive;
  }
  return route;
}
