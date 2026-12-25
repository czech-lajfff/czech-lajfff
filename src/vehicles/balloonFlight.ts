import { inPositionLimit } from '../geo/limits';

/** Pure hot-air-balloon flight logic: launch window, weather, drift and descent. */

/** Use the lower end of the published 60–120 minute flight duration. */
export const BALLOON_FLIGHT_SECONDS = 60 * 60;
/** The operator lists surface winds above 5 m/s as a reason to cancel. */
export const BALLOON_MAX_WIND_MS = 5;
/** Prague sightseeing flights take place in the morning after sunrise. */
export const BALLOON_MORNING_HOURS = 4;
/** The crew starts preparing the balloon a short time before sunrise. */
export const BALLOON_PREPARATION_MINUTES = 15;
/** Time needed for a normal pilot-controlled descent from cruise height. */
export const BALLOON_DESCENT_SECONDS = 240;
/** Keep the basket well inside the mapped area while the pilot lands. */
export const BALLOON_BOUNDARY_MARGIN_M = 150;
/** Begin the map-edge descent early enough to accommodate small wind changes. */
export const BALLOON_BOUNDARY_BUFFER_SECONDS = 20;
/** Do not offer an early landing while the basket is still at ground level. */
export const BALLOON_MIN_LANDING_ALTITUDE_M = 35;

/** Typical balloon altitude is around 300 m; the pilot varies it during the flight. */
export const BALLOON_CRUISE_ALTITUDE_M = 300;
const CLIMB_SECONDS = 180;
const ALTITUDE_SWING_M = 110;

export type BalloonUnavailable = 'time' | 'wind' | 'precipitation' | 'visibility' | 'storm';
export type BalloonLandingReason = 'requested' | 'boundary' | 'scheduled';

export interface BalloonConditions {
  /** Current in-game hour minus sunrise in Prague. */
  hoursAfterSunrise: number;
  windMs: number;
  rain: number;
  snow: number;
  /** In-game visibility scale, 0–1; low values represent fog or precipitation. */
  visibilityScale: number;
  thunder: boolean;
}

export interface BalloonBounds { minX: number; minZ: number; maxX: number; maxZ: number }

export interface BalloonFlightState {
  x: number;
  z: number;
  /** Active flight time; it advances with the game simulation, not wall-clock jumps. */
  elapsed: number;
  altitude: number;
  burning: boolean;
  /** Seconds spent descending, or null until the pilot begins the approach. */
  descentElapsed: number | null;
  descentDuration: number;
  descentFromAltitude: number;
  landingReason: BalloonLandingReason | null;
}

export interface BalloonFlightSave {
  state: BalloonFlightState;
  heading: number;
  /** Recommended touchdown area; it is checked again against loaded world geometry. */
  landingTarget: { x: number; z: number } | null;
}

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** Prague flight constraints apart from the sunrise window. */
export function balloonWeatherUnavailable(conditions: BalloonConditions): BalloonUnavailable | null {
  if (!Number.isFinite(conditions.windMs) || conditions.windMs > BALLOON_MAX_WIND_MS) return 'wind';
  if (conditions.rain > 0.05 || conditions.snow > 0.05) return 'precipitation';
  if (conditions.visibilityScale < 0.6) return 'visibility';
  if (conditions.thunder) return 'storm';
  return null;
}

/** Whether the balloon can be on the launch field: prep before sunrise through the end of the morning window. */
export function balloonVisibleForFlights(conditions: BalloonConditions): boolean {
  const hours = conditions.hoursAfterSunrise;
  return hours >= -BALLOON_PREPARATION_MINUTES / 60 && hours <= BALLOON_MORNING_HOURS
    && balloonWeatherUnavailable(conditions) === null;
}

/** Prague sightseeing flight constraints; null means that take-off is permitted. */
export function balloonUnavailable(conditions: BalloonConditions): BalloonUnavailable | null {
  if (conditions.hoursAfterSunrise < 0 || conditions.hoursAfterSunrise > BALLOON_MORNING_HOURS) return 'time';
  return balloonWeatherUnavailable(conditions);
}

/** Basket floor height above ground: climb, pilot-controlled cruise changes, then descent. */
export function balloonAltitude(elapsed: number): number {
  const t = Math.max(0, Math.min(BALLOON_FLIGHT_SECONDS, elapsed));
  if (t <= CLIMB_SECONDS) return BALLOON_CRUISE_ALTITUDE_M * smoothstep(t / CLIMB_SECONDS);
  if (t >= BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS)
    return BALLOON_CRUISE_ALTITUDE_M * (1 - smoothstep((t - (BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS)) / BALLOON_DESCENT_SECONDS));
  const cruiseDuration = BALLOON_FLIGHT_SECONDS - CLIMB_SECONDS - BALLOON_DESCENT_SECONDS;
  const phase = (t - CLIMB_SECONDS) / cruiseDuration;
  return BALLOON_CRUISE_ALTITUDE_M + ALTITUDE_SWING_M * Math.sin(phase * Math.PI * 2);
}

export function newBalloonFlightState(x: number, z: number): BalloonFlightState {
  return {
    x, z, elapsed: 0, altitude: 0, burning: true,
    descentElapsed: null, descentDuration: BALLOON_DESCENT_SECONDS, descentFromAltitude: 0,
    landingReason: null,
  };
}

/** Start a gradual descent without changing the basket's position or ending the flight. */
export function beginBalloonDescent(
  state: BalloonFlightState,
  reason: BalloonLandingReason,
  duration = BALLOON_DESCENT_SECONDS,
): BalloonFlightState {
  if (state.descentElapsed !== null) return state;
  const seconds = Number.isFinite(duration) ? Math.max(60, Math.min(BALLOON_DESCENT_SECONDS, duration)) : BALLOON_DESCENT_SECONDS;
  return {
    ...state,
    descentElapsed: 0,
    descentDuration: seconds,
    descentFromAltitude: Math.max(0, state.altitude),
    landingReason: reason,
    burning: false,
  };
}

/** Seconds until the wind would carry the basket to the inset map edge; Infinity means no edge on this course. */
export function balloonSecondsToMapEdge(
  state: Pick<BalloonFlightState, 'x' | 'z'>,
  windX: number,
  windZ: number,
  windMs: number,
  bounds: BalloonBounds,
  margin = BALLOON_BOUNDARY_MARGIN_M,
): number {
  const directionLength = Math.hypot(windX, windZ);
  const speed = Number.isFinite(windMs) ? Math.max(0, windMs) : 0;
  if (directionLength < 1e-6 || speed < 1e-6) return Infinity;
  const vx = windX / directionLength * speed;
  const vz = windZ / directionLength * speed;
  const axisTime = (position: number, velocity: number, min: number, max: number): number => {
    if (velocity > 1e-6) return Math.max(0, (max - margin - position) / velocity);
    if (velocity < -1e-6) return Math.max(0, (min + margin - position) / velocity);
    return Infinity;
  };
  return Math.min(axisTime(state.x, vx, bounds.minX, bounds.maxX), axisTime(state.z, vz, bounds.minZ, bounds.maxZ));
}

/** Seconds left until touchdown if the descent has begun, otherwise until the one-hour limit. */
export function balloonSecondsToLanding(state: BalloonFlightState): number {
  return state.descentElapsed === null
    ? Math.max(0, BALLOON_FLIGHT_SECONDS - state.elapsed)
    : Math.max(0, state.descentDuration - state.descentElapsed);
}

/**
 * A balloon has no horizontal propulsion; its position follows the current in-game wind.
 * Direction is normalized so its length cannot alter drift speed. When bounds are supplied,
 * the pilot starts descending before the inset edge and the state never leaves that rectangle.
 */
export function stepBalloonFlight(
  state: BalloonFlightState,
  dt: number,
  windX: number,
  windZ: number,
  windMs: number,
  bounds?: BalloonBounds,
): BalloonFlightState {
  const seconds = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  const speed = Number.isFinite(windMs) ? Math.max(0, windMs) : 0;
  const length = Math.hypot(windX, windZ);
  const dx = length > 1e-6 ? windX / length : 0;
  const dz = length > 1e-6 ? windZ / length : 0;
  let descentElapsed = state.descentElapsed;
  let descentDuration = state.descentDuration;
  let descentFromAltitude = state.descentFromAltitude;
  let landingReason = state.landingReason;
  if (descentElapsed === null && bounds && balloonSecondsToMapEdge(state, windX, windZ, speed, bounds)
    <= BALLOON_DESCENT_SECONDS + BALLOON_BOUNDARY_BUFFER_SECONDS) {
    const start = beginBalloonDescent(state, 'boundary');
    descentElapsed = start.descentElapsed;
    descentDuration = start.descentDuration;
    descentFromAltitude = start.descentFromAltitude;
    landingReason = start.landingReason;
  }

  const elapsed = Math.min(BALLOON_FLIGHT_SECONDS, Math.max(0, state.elapsed) + seconds);
  if (descentElapsed === null && elapsed >= BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS) {
    const untilStart = Math.max(0, BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS - state.elapsed);
    descentElapsed = Math.max(0, seconds - untilStart);
    descentDuration = BALLOON_DESCENT_SECONDS;
    descentFromAltitude = Math.max(0, state.altitude);
    landingReason = 'scheduled';
  } else if (descentElapsed !== null) {
    descentElapsed += seconds;
  }

  const altitude = descentElapsed === null
    ? balloonAltitude(elapsed)
    : descentFromAltitude * (1 - smoothstep(descentElapsed / Math.max(1, descentDuration)));
  const nextAltitude = descentElapsed === null
    ? balloonAltitude(Math.min(BALLOON_FLIGHT_SECONDS, elapsed + 8))
    : altitude;
  let x = state.x + dx * speed * seconds;
  let z = state.z + dz * speed * seconds;
  if (bounds) {
    x = Math.max(bounds.minX + BALLOON_BOUNDARY_MARGIN_M, Math.min(bounds.maxX - BALLOON_BOUNDARY_MARGIN_M, x));
    z = Math.max(bounds.minZ + BALLOON_BOUNDARY_MARGIN_M, Math.min(bounds.maxZ - BALLOON_BOUNDARY_MARGIN_M, z));
  }
  return {
    x, z, elapsed, altitude,
    burning: descentElapsed === null && nextAltitude > altitude + 0.05,
    descentElapsed, descentDuration, descentFromAltitude, landingReason,
  };
}

/** Final approach starts here: below this height the pilot steers for the chosen open spot. */
export const BALLOON_FINAL_ALTITUDE_M = 24;
const MAX_VERTICAL_MS = 2.5;
const FINAL_GLIDE_MS = 2.5;

/**
 * Last metres of a landing. The basket heads for the target instead of drifting past it and stays
 * above the roofs until the spot is close; height changes gradually, so nothing jumps.
 * Without a target the balloon holds its height and keeps drifting with the wind.
 */
export function stepBalloonApproach(
  before: Pick<BalloonFlightState, 'x' | 'z' | 'altitude'>,
  after: BalloonFlightState,
  target: { x: number; z: number } | null,
  dt: number,
  windMs: number,
): BalloonFlightState {
  const seconds = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  let { x, z } = after, distance = Infinity;
  if (target) {
    const dx = target.x - before.x, dz = target.z - before.z, d = Math.hypot(dx, dz);
    const step = Math.min(d, Math.max(FINAL_GLIDE_MS, Number.isFinite(windMs) ? windMs : 0) * seconds);
    x = before.x + (d > 0 ? dx / d * step : 0);
    z = before.z + (d > 0 ? dz / d * step : 0);
    distance = d - step;
  }
  const floor = distance < 0.1 ? 0 : Math.min(BALLOON_FINAL_ALTITUDE_M, 3 + distance * 0.6);
  const wanted = Math.max(after.altitude, floor);
  const limit = MAX_VERTICAL_MS * seconds;
  return { ...after, x, z, altitude: before.altitude + Math.max(-limit, Math.min(limit, wanted - before.altitude)) };
}

/** Validate the optional in-flight save field; malformed balloon state must not block loading the rest of a save. */
export function readBalloonFlightSave(input: unknown): BalloonFlightSave | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  const rawState = raw.state;
  if (typeof rawState !== 'object' || rawState === null || Array.isArray(rawState)) return undefined;
  const s = rawState as Record<string, unknown>;
  const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  if (!finite(s.x) || !finite(s.z) || !inPositionLimit(s.x, s.z)
      || !finite(s.elapsed) || s.elapsed < 0 || s.elapsed > BALLOON_FLIGHT_SECONDS
      || !finite(s.altitude) || s.altitude < 0 || s.altitude > 500
      || !finite(s.descentDuration) || s.descentDuration < 60 || s.descentDuration > BALLOON_DESCENT_SECONDS
      || !finite(s.descentFromAltitude) || s.descentFromAltitude < 0 || s.descentFromAltitude > 500
      || typeof s.burning !== 'boolean'
      || !(s.descentElapsed === null || (finite(s.descentElapsed) && s.descentElapsed >= 0 && s.descentElapsed <= BALLOON_FLIGHT_SECONDS))
      || !(s.landingReason === null || s.landingReason === 'requested' || s.landingReason === 'boundary' || s.landingReason === 'scheduled')
      || !finite(raw.heading)) return undefined;
  const target = raw.landingTarget;
  let landingTarget: { x: number; z: number } | null = null;
  if (typeof target === 'object' && target !== null && !Array.isArray(target)) {
    const p = target as Record<string, unknown>;
    if (!finite(p.x) || !finite(p.z) || !inPositionLimit(p.x, p.z)) return undefined;
    landingTarget = { x: p.x, z: p.z };
  } else if (target !== null && target !== undefined) return undefined;
  return {
    state: {
      x: s.x, z: s.z, elapsed: s.elapsed, altitude: s.altitude, burning: s.burning,
      descentElapsed: s.descentElapsed as number | null,
      descentDuration: s.descentDuration,
      descentFromAltitude: s.descentFromAltitude,
      landingReason: s.landingReason as BalloonLandingReason | null,
    },
    heading: raw.heading,
    landingTarget,
  };
}
