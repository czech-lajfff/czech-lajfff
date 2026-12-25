/** Road physics for player-driven cars; pure calculations without Three.js, DOM, or game state. */
import { lerp } from '../core/util';

export const GRAVITY_MPS2 = 9.80665;

/**
 * Representative longitudinal tire-road friction coefficients. These are not universal material constants:
 * actual grip also depends on the tire, speed, water film, temperature, and surface texture.
 */
export type RoadSurface = 'asphalt' | 'sett' | 'paving' | 'concrete' | 'unpaved';
interface FrictionRange { dry: number; wet: number; snow: number }
export const ROAD_FRICTION: Readonly<Record<RoadSurface, FrictionRange>> = {
  asphalt: { dry: 0.80, wet: 0.55, snow: 0.20 },
  sett: { dry: 0.60, wet: 0.35, snow: 0.20 },
  paving: { dry: 0.60, wet: 0.35, snow: 0.20 },
  concrete: { dry: 0.80, wet: 0.70, snow: 0.20 },
  unpaved: { dry: 0.55, wet: 0.35, snow: 0.15 },
};

/** Reference vehicle data at operating mass, including fluids and a 75 kg driver but no additional payload. */
export interface RoadVehicleSpec {
  massKg: number;
  payloadCapacityKg: number;
  powerKw: number;
  cgHeightM: number;
  payloadCgHeightM: number;
  maxSteerAngleRad: number;
  /** Reference brake deceleration at the maximum permitted mass (m/s²). */
  grossBrakeDecelerationMps2: number;
}

const clamp01 = (x: number): number => Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;

/** Blend dry, wet, and snow-covered surface grip; wet and snowCover are in the 0–1 range. */
export function roadFriction(surface: RoadSurface, wet = 0, snowCover = 0): number {
  const values = ROAD_FRICTION[surface] ?? ROAD_FRICTION.asphalt;
  return lerp(lerp(values.dry, values.wet, clamp01(wet)), values.snow, clamp01(snowCover));
}

/** Vehicle mass with payload capped at capacity; negative and non-finite payloads add no mass. */
export function vehicleMassKg(spec: RoadVehicleSpec, payloadKg = 0): number {
  const load = Number.isFinite(payloadKg) ? Math.max(0, Math.min(spec.payloadCapacityKg, payloadKg)) : 0;
  return Math.max(1, spec.massKg + load);
}

/** Mass-weighted centre-of-gravity height of the vehicle and its payload. */
export function centreOfGravityHeightM(spec: RoadVehicleSpec, payloadKg = 0): number {
  const load = Number.isFinite(payloadKg) ? Math.max(0, Math.min(spec.payloadCapacityKg, payloadKg)) : 0;
  const mass = vehicleMassKg(spec, load);
  return (spec.massKg * spec.cgHeightM + load * spec.payloadCgHeightM) / mass;
}

/** Braking deceleration limited by tire grip and brake force rated for maximum vehicle mass. */
export function brakingDecelerationMps2(spec: RoadVehicleSpec, payloadKg: number, friction: number): number {
  const grossMass = vehicleMassKg(spec, spec.payloadCapacityKg);
  const mass = vehicleMassKg(spec, payloadKg);
  const brakeForcePerMass = Math.max(0, spec.grossBrakeDecelerationMps2) * grossMass / mass;
  return Math.max(0, Math.min(Math.max(0, friction) * GRAVITY_MPS2, brakeForcePerMass));
}

/** Braking distance without reaction time, from v² = 2as. Speed may be signed. */
export function brakingDistanceM(speedMps: number, decelerationMps2: number): number {
  if (!Number.isFinite(speedMps)) return 0;
  if (!(decelerationMps2 > 0) || !Number.isFinite(decelerationMps2)) return Infinity;
  return speedMps * speedMps / (2 * decelerationMps2);
}

/** Acceleration from wheel power, mass, and tire grip; it fades smoothly to zero at top speed. */
export function driveAccelerationMps2(
  spec: RoadVehicleSpec, payloadKg: number, speedMps: number, maxSpeedMps: number, friction: number,
): number {
  const mass = vehicleMassKg(spec, payloadKg);
  if (!(spec.powerKw > 0) || !(maxSpeedMps > 0) || !Number.isFinite(speedMps)) return 0;
  const speed = Math.abs(speedMps);
  const wheelPowerW = spec.powerKw * 1000 * 0.85;
  // Without gear ratios, this approximates usable power near 65 km/h rather than peak launch acceleration.
  const powerLimited = wheelPowerW / (mass * Math.max(18, speed));
  // Only part of total tire grip is available at the driven wheels during acceleration.
  const tractionLimited = Math.max(0, friction) * GRAVITY_MPS2 * 0.45;
  const topSpeedFade = Math.max(0, Math.min(1, (maxSpeedMps - speed) / (maxSpeedMps * 0.08)));
  return Math.max(0, Math.min(powerLimited, tractionLimited) * topSpeedFade);
}

/** Body dimensions are used to estimate frontal area, not to identify a real vehicle. */
export type CoastVehicleSpec = RoadVehicleSpec & { width: number; height: number };

/** Signed rolling, aerodynamic and engine resistance on level ground (m/s²). */
export function coastAccelerationMps2(spec: CoastVehicleSpec, payloadKg: number, speedMps: number): number {
  if (!Number.isFinite(speedMps) || speedMps === 0) return 0;
  const mass = vehicleMassKg(spec, payloadKg), speed = Math.abs(speedMps);
  // Cd 0.32 and 85 % of the width × height bounding rectangle approximate a car's frontal area.
  const cdA = 0.32 * 0.85 * Math.max(0, spec.width) * Math.max(0, spec.height);
  const rolling = 0.012 * GRAVITY_MPS2;
  const aerodynamic = 0.5 * 1.2 * cdA * speed * speed / mass;
  // Representative drivetrain drag of 0.4 N per kg of unladen mass (530 N for a hatchback), tapered near rest;
  // model assumption, not measured per model.
  const engine = 0.4 * spec.massKg * Math.min(1, speed / 3) / mass;
  return -Math.sign(speedMps) * (rolling + aerodynamic + engine);
}

/** Longitudinal pedal acceleration; negative input brakes forward motion and controls reversing. */
export function pedalAccelerationMps2(
  spec: CoastVehicleSpec, payloadKg: number, speedMps: number, throttle: number, maxSpeedMps: number, friction: number,
): number {
  if (!Number.isFinite(speedMps)) return 0;
  const pedal = Number.isFinite(throttle) ? Math.max(-1, Math.min(1, throttle)) : 0;
  const coast = coastAccelerationMps2(spec, payloadKg, speedMps) * (1 - Math.abs(pedal));
  if (!pedal) return coast;
  const brake = brakingDecelerationMps2(spec, payloadKg, friction);
  if (pedal > 0) {
    return coast + (speedMps < 0 ? brake : driveAccelerationMps2(spec, payloadKg, speedMps, maxSpeedMps, friction)) * pedal;
  }
  const reverseThrottle = -pedal;
  return coast + (speedMps > 0
    ? -brake * reverseThrottle
    : -driveAccelerationMps2(spec, payloadKg, speedMps, maxSpeedMps, friction) * 0.6 * reverseThrottle);
}

/** Integrate one road-vehicle step without resistance alone reversing its direction. */
export function roadSpeedAfterStep(
  spec: CoastVehicleSpec, payloadKg: number, speedMps: number, throttle: number, maxSpeedMps: number, friction: number, dt: number,
): number {
  if (!Number.isFinite(speedMps)) return 0;
  if (!(dt > 0) || !Number.isFinite(dt)) return speedMps;
  const pedal = Number.isFinite(throttle) ? Math.max(-1, Math.min(1, throttle)) : 0;
  const next = speedMps + pedalAccelerationMps2(spec, payloadKg, speedMps, pedal, maxSpeedMps, friction) * dt;
  return speedMps !== 0 && Math.sign(next) !== Math.sign(speedMps) ? 0 : next;
}

/** Maximum safe lateral acceleration; reserves 15% of the static rollover threshold before tire grip is lost. */
export function lateralLimitMps2(friction: number, halfTrackM: number, cgHeightM: number): number {
  const tyre = Math.max(0, friction) * GRAVITY_MPS2;
  const rollover = cgHeightM > 0 ? GRAVITY_MPS2 * Math.max(0, halfTrackM) / cgHeightM * 0.85 : tyre;
  return Math.max(0, Math.min(tyre, rollover));
}

/** Steering-angle limit from tire grip and speed; full steering lock remains available at a standstill. */
export function steeringAngleRad(
  spec: RoadVehicleSpec, payloadKg: number, speedMps: number, input: number, friction: number,
  wheelbaseM: number, halfTrackM: number,
): number {
  const command = Number.isFinite(input) ? Math.max(-1, Math.min(1, input)) : 0;
  const requested = command * spec.maxSteerAngleRad;
  const speed = Math.abs(speedMps);
  if (speed < 0.5 || !command) return requested;
  const cgHeight = centreOfGravityHeightM(spec, payloadKg);
  const limit = lateralLimitMps2(friction, halfTrackM, cgHeight);
  const gripAngle = Math.atan(limit * wheelbaseM / (speed * speed));
  return Math.max(-gripAngle, Math.min(gripAngle, requested));
}

/** Minimum instantaneous radius: steering lock at low speed, tire grip and CoG height at higher speed. */
export function turningRadiusM(
  spec: RoadVehicleSpec, payloadKg: number, speedMps: number, steerAngle: number, friction: number,
  wheelbaseM: number, halfTrackM: number,
): number {
  const steering = Math.abs(steerAngle);
  if (steering < 1e-6) return Infinity;
  const geometric = wheelbaseM / Math.abs(Math.tan(steerAngle));
  const cgHeight = centreOfGravityHeightM(spec, payloadKg);
  const lateral = lateralLimitMps2(friction, halfTrackM, cgHeight);
  const dynamic = lateral > 0 ? speedMps * speedMps / lateral : Infinity;
  return Math.max(geometric, dynamic);
}

/** Visual body roll in a turn; suspension damping limits static load transfer. */
export function cornerRollRad(spec: RoadVehicleSpec, payloadKg: number, lateralAccelMps2: number, halfTrackM: number): number {
  const cgHeight = centreOfGravityHeightM(spec, payloadKg);
  const raw = lateralAccelMps2 * cgHeight / (GRAVITY_MPS2 * Math.max(0.1, halfTrackM));
  return Math.max(-0.20, Math.min(0.20, raw * 0.28));
}

/** Visual nose dive under braking and corresponding nose lift under acceleration. */
export function brakingPitchRad(
  spec: RoadVehicleSpec, payloadKg: number, longitudinalAccelMps2: number, wheelbaseM: number,
): number {
  if (!longitudinalAccelMps2) return 0;
  const cgHeight = centreOfGravityHeightM(spec, payloadKg);
  const raw = -longitudinalAccelMps2 * cgHeight / (GRAVITY_MPS2 * Math.max(0.1, wheelbaseM));
  return Math.max(-0.08, Math.min(0.08, raw * 0.42));
}
