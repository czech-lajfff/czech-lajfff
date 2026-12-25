import type { AvatarDims } from '../player/avatarPose';

export type ClimbingKind = 'wall' | 'boulder';
export type ClimbLimb = 'leftHand' | 'rightHand' | 'leftFoot' | 'rightFoot';
export type ClimbGradeSystem = 'UIAA' | 'Fb';

export interface ClimbContact {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Chyt na stěně: střed a velikost, ze které se kreslí i počítá úchop (`holdScale`). */
export interface ClimbHold extends ClimbContact { readonly size: number }

export interface ClimbMove {
  readonly limb: ClimbLimb;
  readonly hold: ClimbHold;
}

export interface ClimbRoute {
  readonly id: string;
  readonly grade: string;
  readonly gradeSystem: ClimbGradeSystem;
  readonly kind: ClimbingKind;
  readonly difficulty: number;
  readonly moveDrain: number;
  readonly baseDrain: number;
  /** Seconds for one controlled hand or foot reposition. */
  readonly moveSeconds: number;
  readonly initial: Readonly<Record<ClimbLimb, ClimbHold>>;
  readonly moves: readonly ClimbMove[];
  /** completed move counts at which a large hold permits a proper rest */
  readonly restAfter: readonly number[];
}

export interface ClimbAttempt {
  readonly phase: 'climbing' | 'fall' | 'done';
  /** number of moves begun, not the index of the next move after one is in progress */
  readonly moveIndex: number;
  readonly currentMove: number;
  readonly moveProgress: number;
  /** usable forearm reserve: 100 is fresh, 0 means the climber can no longer hold on */
  readonly reserve: number;
  readonly elapsed: number;
  readonly succeeded: boolean;
}

export interface ClimbControls {
  /** one fresh press of forward, regardless of input source (keyboard, touch or gamepad) */
  readonly advance: boolean;
  readonly rest: boolean;
}

export interface ClimbFall {
  readonly kind: ClimbingKind;
  /** root height over the mat/floor, in metres */
  readonly height: number;
  readonly velocity: number;
  readonly phase: 'fall' | 'lower' | 'landed';
  readonly elapsed: number;
  /** the rope catches after this drop; unused by bouldering */
  readonly catchHeight: number;
}

export const CLIMB_REST_RECOVERY = 2.8;
export const CLIMB_GRAVITY = 9.81;
const MAX_STEP = 1 / 60;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Surface offset for a simple, generic overhanging wall profile. */
export function wallFaceOffset(y: number, height: number, overhang: number, verticalHeight = height * 0.36): number {
  if (!(height > 0) || !(overhang >= 0) || !Number.isFinite(y + height + overhang + verticalHeight)) return 0;
  return overhang * clamp((y - verticalHeight) / Math.max(0.01, height - verticalHeight), 0, 1);
}

const START_HOLD = 0.125;
/** poloosy chytu (x, y, z) podle jeho velikosti */
export const holdScale = (size: number): [number, number, number] => [size * 1.15, size * 0.7, size * 0.7];
/** natočení chytu kolem svislé osy: hrana, za kterou se drží, míří zhruba podél stěny */
export const holdYaw = (index: number, route: number): number => ((index * 0.71 + route) % 0.7) - 0.35;

/** osa cesty: uprostřed mezi výchozími chyty rukou */
export const routeLane = (route: ClimbRoute): number => (route.initial.leftHand.x + route.initial.rightHand.x) / 2;

interface RouteSpec {
  id: string;
  grade: string;
  gradeSystem: ClimbGradeSystem;
  kind: ClimbingKind;
  lane: number;
  laneCount: number;
  width: number;
  height: number;
  overhang: number;
  verticalHeight: number;
  cycles: number;
  rise: number;
  restEvery: number;
  difficulty: number;
}

function routeFromSpec(spec: RouteSpec): ClimbRoute {
  const usable = Math.max(0.1, spec.width - 0.8);
  const lane = spec.laneCount <= 1 ? 0 : -usable / 2 + usable * spec.lane / (spec.laneCount - 1);
  // chyt je přišroubovaný: zadní stranou se dotýká plochy stěny
  const bolt = (x: number, y: number, size: number): ClimbHold => ({
    x, y, z: wallFaceOffset(y, spec.height, spec.overhang, spec.verticalHeight) + holdScale(size)[2] * 0.75, size,
  });
  const initial: Record<ClimbLimb, ClimbHold> = {
    leftHand: bolt(lane - 0.2, 1.42, START_HOLD),
    rightHand: bolt(lane + 0.2, 1.42, START_HOLD),
    leftFoot: bolt(lane - 0.19, 0.34, START_HOLD),
    rightFoot: bolt(lane + 0.19, 0.34, START_HOLD),
  };
  const moves: ClimbMove[] = [];
  const restAfter: number[] = [];
  const side = (cycle: number, limb: number) => {
    const pattern = ((cycle * 3 + limb + spec.lane) % 4) - 1.5;
    return pattern * Math.min(0.08 + spec.difficulty * 0.025, 0.17);
  };
  // ruka má chyt vždycky na své straně cesty: zkřížená paže by šla přes obličej
  const wide = (cycle: number, limb: number) => 0.27 + side(cycle, limb) * 0.45;
  for (let cycle = 0; cycle < spec.cycles; cycle++) {
    const rise = (cycle + 1) * spec.rise;
    const point = (x: number, y: number, n: number): ClimbHold => bolt(lane + x, y, 0.075 + ((cycle * 4 + n + spec.lane) % 3) * 0.016);
    moves.push(
      { limb: 'rightHand', hold: point(wide(cycle, 0), initial.rightHand.y + rise, 0) },
      { limb: 'leftFoot', hold: point(-0.2 + side(cycle, 1), initial.leftFoot.y + rise, 1) },
      { limb: 'leftHand', hold: point(-wide(cycle, 2), initial.leftHand.y + rise, 2) },
      { limb: 'rightFoot', hold: point(0.2 + side(cycle, 3), initial.rightFoot.y + rise, 3) },
    );
    if (cycle + 1 < spec.cycles && (cycle + 1) % spec.restEvery === 0) restAfter.push(moves.length);
  }
  return {
    id: spec.id,
    grade: spec.grade,
    gradeSystem: spec.gradeSystem,
    kind: spec.kind,
    difficulty: spec.difficulty,
    moveDrain: 0.9 + spec.difficulty * 0.3,
    baseDrain: 0.42 + spec.difficulty * 0.12,
    moveSeconds: spec.kind === 'wall' ? 1.5 : 1.3,
    initial,
    moves,
    restAfter,
  };
}

/** Six generic lines that span the documented UIAA 5–7 range at the Strahov wall. */
export const WALL_CLIMB_ROUTES: readonly ClimbRoute[] = [
  ['V', 0.6, 0.54, 3], ['V+', 0.9, 0.55, 3], ['VI−', 1.2, 0.56, 4],
  ['VI', 1.5, 0.57, 4], ['VI+', 1.8, 0.58, 5], ['VII−', 2.1, 0.59, 5],
].map(([grade, difficulty, rise, restEvery], lane) => routeFromSpec({
  id: `wall-${lane + 1}`, grade: String(grade), gradeSystem: 'UIAA', kind: 'wall', lane, laneCount: 6,
  width: 4.6, height: 10, overhang: 2.1, verticalHeight: 3.6, cycles: 14,
  rise: Number(rise), restEvery: Number(restEvery), difficulty: Number(difficulty),
}));

/** Generic boulder problems use Fontainebleau grades; their holds are not claimed as surveyed routes. */
export const BOULDER_CLIMB_ROUTES: readonly ClimbRoute[] = [
  ['4', 0.5, 0.35, 2], ['5A', 0.8, 0.36, 3], ['5C', 1.1, 0.37, 3],
  ['6A', 1.4, 0.38, 4], ['6B', 1.8, 0.39, 4], ['6C', 2.1, 0.4, 5],
].map(([grade, difficulty, rise, restEvery], lane) => routeFromSpec({
  id: `boulder-${lane + 1}`, grade: String(grade), gradeSystem: 'Fb', kind: 'boulder', lane, laneCount: 6,
  width: 6.2, height: 3.6, overhang: 0.65, verticalHeight: 2.2, cycles: 6,
  rise: Number(rise), restEvery: Number(restEvery), difficulty: Number(difficulty),
}));

export function startClimbAttempt(initialReserve = 100): ClimbAttempt {
  return { phase: 'climbing', moveIndex: 0, currentMove: -1, moveProgress: 0, reserve: clamp(initialReserve, 0, 100), elapsed: 0, succeeded: false };
}

/**
 * Advance a route attempt in bounded substeps, so fatigue and reach animation do not depend on render FPS.
 * `advance` is consumed at most once per call; the caller supplies a fresh edge from any input device.
 */
export function stepClimbAttempt(state: ClimbAttempt, route: ClimbRoute, dt: number, controls: ClimbControls): ClimbAttempt {
  if (state.phase !== 'climbing' || !Number.isFinite(dt) || dt <= 0) return state;
  const next: {
    phase: ClimbAttempt['phase']; moveIndex: number; currentMove: number; moveProgress: number;
    reserve: number; elapsed: number; succeeded: boolean;
  } = { ...state };
  let remaining = Math.min(dt, 0.5), advance = controls.advance;
  while (remaining > 1e-9 && next.phase === 'climbing') {
    const h = Math.min(remaining, MAX_STEP);
    next.elapsed += h;
    const goodRest = next.currentMove === -1 && controls.rest && route.restAfter.includes(next.moveIndex);
    next.reserve = clamp(next.reserve - route.baseDrain * h + (goodRest ? CLIMB_REST_RECOVERY * h : 0), 0, 100);
    if (advance && next.currentMove === -1 && next.moveIndex < route.moves.length && !goodRest) {
      next.currentMove = next.moveIndex;
      next.moveIndex++;
      next.moveProgress = 0;
      next.reserve = clamp(next.reserve - route.moveDrain, 0, 100);
      advance = false;
    } else if (advance) advance = false;
    if (next.currentMove >= 0) {
      next.moveProgress = Math.min(1, next.moveProgress + h / route.moveSeconds);
      if (next.moveProgress >= 1) next.currentMove = -1;
    }
    if (next.reserve <= 0) {
      next.phase = 'fall';
      next.currentMove = -1;
      next.moveProgress = 0;
    } else if (next.moveIndex >= route.moves.length && next.currentMove === -1) {
      next.phase = 'done';
      next.succeeded = true;
    }
    remaining -= h;
  }
  return next;
}

export function limbReach(dims: AvatarDims, scale: number, limb: ClimbLimb): number {
  if (!Number.isFinite(scale) || scale <= 0) return 0;
  return limb.endsWith('Hand')
    ? (dims.upperArm + dims.forearm + dims.handLen * 0.35) * scale * 0.98
    : (dims.hipY - dims.ankleY + dims.toeZ * 0.15) * scale * 0.98;
}

/** 3D distance from a joint to a hold; no stretching beyond the measured limb length is allowed. */
export function canReachClimbHold(dims: AvatarDims, scale: number, limb: ClimbLimb, joint: ClimbContact, hold: ClimbContact): boolean {
  if (![joint.x, joint.y, joint.z, hold.x, hold.y, hold.z].every(Number.isFinite)) return false;
  const distance = Math.hypot(hold.x - joint.x, hold.y - joint.y, hold.z - joint.z);
  return distance <= limbReach(dims, scale, limb) + 1e-6;
}

export function beginClimbFall(height: number, kind: ClimbingKind): ClimbFall {
  const h = Math.max(0, Number.isFinite(height) ? height : 0);
  return { kind, height: h, velocity: 0, phase: 'fall', elapsed: 0,
    catchHeight: kind === 'wall' ? Math.max(0.45, h - 1.5) : 0 };
}

/** Five minutes of easy activity/rest returns a depleted forearm reserve between boulder attempts. */
export function recoverForearmReserve(reserve: number, dt: number): number {
  if (!Number.isFinite(reserve) || !Number.isFinite(dt) || dt <= 0) return clamp(Number.isFinite(reserve) ? reserve : 0, 0, 100);
  return clamp(reserve + (100 / 300) * dt, 0, 100);
}

/** Rope fall is caught after at most 1.5 m and lowered; bouldering falls freely onto the pad. */
export function stepClimbFall(state: ClimbFall, dt: number): ClimbFall {
  if (state.phase === 'landed' || !Number.isFinite(dt) || dt <= 0) return state;
  const step = Math.min(dt, 0.5);
  let height = state.height, velocity = state.velocity, phase: ClimbFall['phase'] = state.phase;
  if (phase === 'fall') {
    velocity -= CLIMB_GRAVITY * step;
    height += velocity * step;
    if (state.kind === 'wall' && height <= state.catchHeight) {
      height = state.catchHeight;
      velocity = 0;
      phase = 'lower';
    } else if (height <= 0) {
      height = 0;
      phase = 'landed';
    }
  } else {
    height = Math.max(0, height - 1.05 * step);
    if (height === 0) phase = 'landed';
  }
  return { ...state, height, velocity, phase, elapsed: state.elapsed + step };
}
