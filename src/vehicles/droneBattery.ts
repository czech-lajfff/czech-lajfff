import { DRONE_LIMITS, type DroneVector } from './droneModel';

/** Game-design estimates, not measurements of a real aircraft. Charge is a fraction from 0 to 1. */
export const DRONE_BATTERY = {
  hoverSeconds: 1200,
  speedCost: 0.35,
  climbCost: 0.5,
  windCost: 0.03,
  returnOffer: 0.20,
  landingReserve: 0.05,
} as const;
export interface DroneBatteryInput { velocity: DroneVector; wind: DroneVector }
export type DroneBatteryAction = 'fly' | 'offer-return' | 'return' | 'land';
const nonNegative = (n: number): number => Number.isFinite(n) ? Math.max(0, n) : 0;
const chargeFraction = (n: number): number => Math.min(1, nonNegative(n));
const component = (n: number): number => Number.isFinite(n) ? n : 0;

/** Fraction of a full battery consumed per second. Wind increases the cost even in a hover. */
export function droneBatteryDrain(input: DroneBatteryInput): number {
  const speed = Math.hypot(component(input.velocity.x), component(input.velocity.z));
  const wind = Math.hypot(component(input.wind.x), component(input.wind.z));
  return (1 + DRONE_BATTERY.speedCost * speed / DRONE_LIMITS.horizontal
    + DRONE_BATTERY.climbCost * nonNegative(input.velocity.y) / DRONE_LIMITS.up
    + DRONE_BATTERY.windCost * wind) / DRONE_BATTERY.hoverSeconds;
}

export function stepDroneBattery(charge: number, input: DroneBatteryInput, dt: number): number {
  return Math.max(0, chargeFraction(charge) - droneBatteryDrain(input) * nonNegative(dt));
}

/** Required charge for a straight return plus landing reserve. An impossible headwind yields Infinity. */
export function droneReturnCharge(distance: number, headwind: number): number {
  const d = nonNegative(distance), wind = nonNegative(headwind);
  if (d === 0) return DRONE_BATTERY.landingReserve;
  const groundSpeed = DRONE_LIMITS.horizontal - wind;
  if (groundSpeed <= 0) return Infinity;
  const rate = droneBatteryDrain({ velocity: { x: groundSpeed, y: 0, z: 0 }, wind: { x: wind, y: 0, z: 0 } });
  return DRONE_BATTERY.landingReserve + d / groundSpeed * rate;
}

/** The caller supplies distance to home and the wind component opposing the return. */
export function droneBatteryAction(charge: number, distance: number, headwind: number): DroneBatteryAction {
  const remaining = chargeFraction(charge);
  if (remaining <= DRONE_BATTERY.landingReserve) return 'land';
  if (remaining <= droneReturnCharge(distance, headwind)) return 'return';
  if (remaining <= DRONE_BATTERY.returnOffer) return 'offer-return';
  return 'fly';
}
