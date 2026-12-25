import { droneReturnCharge, type DroneBatteryAction } from './droneBattery';
import type { DroneVector } from './droneModel';

export type DroneFlightPhase = 'stowed' | 'takeoff' | 'flying' | 'returning' | 'landing' | 'landed';
export type DroneFlightReason = 'headwind' | 'battery' | null;
export interface DroneFlightState { phase: DroneFlightPhase; offerReturn: boolean; reason: DroneFlightReason }
export interface DroneFlightInput {
  position: DroneVector;
  home: DroneVector;
  groundY: number;
  wind: DroneVector;
  battery: DroneBatteryAction;
  command: 'none' | 'takeoff' | 'return' | 'land' | 'resume';
}
export const initialDroneFlight = (): DroneFlightState => ({ phase: 'stowed', offerReturn: false, reason: null });

/** Pure flight-mode decisions; movement and collision handling are the caller's responsibility. */
export function stepDroneFlight(previous: DroneFlightState, input: DroneFlightInput): DroneFlightState {
  let { phase, reason } = previous;
  const active = phase === 'takeoff' || phase === 'flying' || phase === 'returning';
  const dx = input.home.x - input.position.x, dz = input.home.z - input.position.z;
  const distance = Math.hypot(dx, dz);
  const headwind = distance > 0 ? Math.max(0, -(input.wind.x * dx + input.wind.z * dz) / distance) : 0;
  const blockedReturn = droneReturnCharge(distance, headwind) === Infinity;
  if ((phase === 'stowed' || phase === 'landed') && input.command === 'takeoff' && input.battery !== 'land') {
    phase = 'takeoff'; reason = null;
  } else if (input.command === 'resume' && (phase === 'returning' || phase === 'landing') && (input.battery === 'fly' || input.battery === 'offer-return')) {
    phase = 'flying'; reason = null;
  } else if (active && (input.battery === 'land' || input.command === 'land')) {
    phase = 'landing'; reason = input.battery === 'land' ? 'battery' : null;
  } else if (active && (phase === 'returning' || input.battery === 'return' || input.command === 'return')) {
    if (blockedReturn) { phase = 'landing'; reason = 'headwind'; }
    else if (distance <= 1) { phase = 'landing'; reason = null; }
    else { phase = 'returning'; reason = null; }
  } else if (phase === 'takeoff' && input.position.y >= input.home.y + 1.5) {
    phase = 'flying';
  } else if (phase === 'landing' && input.position.y <= input.groundY + 0.1) {
    phase = 'landed';
  }
  return { phase, reason, offerReturn: phase === 'flying' && input.battery === 'offer-return' };
}
