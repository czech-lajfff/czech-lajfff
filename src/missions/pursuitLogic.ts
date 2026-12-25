/** Safety-focused pursuit thresholds; these gameplay timings are not police regulations. */
export const PURSUIT = {
  sightRange: 125,
  lostSeconds: 5,
  riskSeconds: 3,
  minGap: 10,
  timeGap: 1.5,
  stopRange: 65,
} as const;

export type PursuitEnd = 'stopped' | 'lost' | 'risk';

export interface PursuitState {
  elapsed: number;
  outOfSight: number;
  unsafe: number;
  unsafeTime: number;
  safeFollowing: number;
  impacts: number;
  end: PursuitEnd | null;
}

export interface PursuitObservation {
  dt: number;
  visible: boolean;
  safelyFollowing: boolean;
  unsafe: boolean;
  targetStopped: boolean;
  impact?: boolean;
}

export const newPursuitState = (): PursuitState => ({
  elapsed: 0, outOfSight: 0, unsafe: 0, unsafeTime: 0, safeFollowing: 0, impacts: 0, end: null,
});

/** A 1.5-second time gap plus a 10 m reserve, measured at the patrol's current speed. */
export function safePursuitGap(speed: number): number {
  return PURSUIT.minGap + Math.max(0, Number.isFinite(speed) ? speed : 0) * PURSUIT.timeGap;
}

/** Never score pursuit time or top speed; only close-following exposure and collisions matter. */
export function advancePursuit(state: PursuitState, sample: PursuitObservation): PursuitState {
  if (state.end) return state;
  if (!Number.isFinite(sample.dt) || sample.dt < 0) throw new RangeError('Invalid pursuit simulation step');
  const next: PursuitState = {
    ...state,
    elapsed: state.elapsed + sample.dt,
    outOfSight: sample.visible ? 0 : state.outOfSight + sample.dt,
    unsafe: sample.unsafe ? state.unsafe + sample.dt : 0,
    unsafeTime: state.unsafeTime + (sample.unsafe ? sample.dt : 0),
    safeFollowing: sample.safelyFollowing ? state.safeFollowing + sample.dt : state.safeFollowing,
    impacts: state.impacts + (sample.impact ? 1 : 0),
  };
  // A collision takes precedence over every other outcome.
  if (sample.impact || next.unsafe >= PURSUIT.riskSeconds) next.end = 'risk';
  else if (sample.targetStopped) next.end = 'stopped';
  else if (next.outOfSight >= PURSUIT.lostSeconds) next.end = 'lost';
  return next;
}

export function pursuitWasSafe(state: PursuitState): boolean {
  return state.impacts === 0 && state.unsafeTime === 0;
}

const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type PursuitDirection = typeof DIRECTIONS[number];

/** Světová strana jízdy: čelo vozu je (sin h, cos h), osa x míří na východ a z na jih. */
export function pursuitDirection(heading: number): PursuitDirection {
  const eighth = Math.round((Math.PI - heading) / (Math.PI / 4));
  return DIRECTIONS[((eighth % 8) + 8) % 8];
}
