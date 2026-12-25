// Vedení postavy po obrazovce podle plánu samostatného života (#259). Čistá logika: kde má postava právě být,
// kam se má dívat a jak rychle jít. Čas i místo určuje plán, tělo ho jen doprovází.
import type { Spot, Trip, TripLeg, WalkPath } from './autoTravel';

/** Kam se tělo dívá dopředu: krátce, aby neřezalo rohy domů. */
const LOOK_MS = 2000;
/** Rychlejší poklus už vypadá jako útěk; větší ztrátu dožene přesun. */
const MAX_PACE = 3.6;
/** Od téhle ztráty se postava přesune, u cíle uvnitř budovy se čeká před dveřmi. */
export const LOST_METERS = 40, DOOR_METERS = 60;

export type Goal = { kind: 'walk' | 'wait' | 'stay'; at: Spot; ahead: Spot } | { kind: 'ride'; at: Spot; ahead: Spot; leg: Exclude<TripLeg, { mode: 'walk' }>; index: number };

/** bod na lomené čáře v daném dílu délky */
export function along(points: readonly number[], share: number): Spot {
  let total = 0;
  for (let i = 2; i < points.length; i += 2) total += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  let left = total * Math.max(0, Math.min(1, share));
  for (let i = 2; i < points.length; i += 2) {
    const ax = points[i - 2], az = points[i - 1], d = Math.hypot(points[i] - ax, points[i + 1] - az);
    if (left <= d) { const k = d ? left / d : 0; return { x: ax + (points[i] - ax) * k, z: az + (points[i + 1] - az) * k }; }
    left -= d;
  }
  return { x: points[points.length - 2], z: points[points.length - 1] };
}

export function tripGoal(trip: Pick<Trip, 'legs'>, elapsedMs: number, from: Spot): Goal {
  let left = Math.max(0, elapsedMs), at = from;
  for (const [index, leg] of trip.legs.entries()) {
    const start = { x: leg.points[0], z: leg.points[1] };
    if (leg.mode === 'walk') {
      if (left < leg.ms) return { kind: 'walk', at: along(leg.points, left / leg.ms), ahead: along(leg.points, (left + LOOK_MS) / leg.ms) };
      left -= leg.ms;
    } else {
      if (left < leg.waitMs) return { kind: 'wait', at: start, ahead: start };
      left -= leg.waitMs;
      if (left < leg.ms) return { kind: 'ride', at: start, ahead: start, leg, index };
      left -= leg.ms;
    }
    at = { x: leg.points[leg.points.length - 2], z: leg.points[leg.points.length - 1] };
  }
  return { kind: 'stay', at, ahead: at };
}

/** Směr a tempo těla k bodu, kde má být za dvě sekundy; 0 = stát. */
export function steer(body: Spot, goal: Pick<Goal, 'ahead'>): { yaw: number; pace: number } {
  const dx = goal.ahead.x - body.x, dz = goal.ahead.z - body.z, d = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, dz), pace: d < 0.6 ? 0 : Math.min(MAX_PACE, d / (LOOK_MS / 1000)) };
}

/** Okruh pro běh: půl trasy tam a stejnou cestou zpět. */
export function runLoop(path: WalkPath | null, meters: number, ms: number): Pick<Trip, 'legs'> | null {
  if (!path || path.points.length < 4) return null;
  const share = Math.min(1, meters / 2 / Math.max(1, path.meters)), out: number[] = [path.points[0], path.points[1]];
  const end = along(path.points, share);
  let walked = 0, total = 0;
  for (let i = 2; i < path.points.length; i += 2) total += Math.hypot(path.points[i] - path.points[i - 2], path.points[i + 1] - path.points[i - 1]);
  for (let i = 2; i < path.points.length; i += 2) {
    walked += Math.hypot(path.points[i] - path.points[i - 2], path.points[i + 1] - path.points[i - 1]);
    if (walked >= total * share) break;
    out.push(path.points[i], path.points[i + 1]);
  }
  out.push(end.x, end.z);
  for (let i = out.length - 4; i >= 0; i -= 2) out.push(out[i], out[i + 1]);
  return { legs: [{ mode: 'walk', ms, meters, points: out }] };
}
