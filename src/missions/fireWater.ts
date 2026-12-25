/** Water model for one simplified hose line shared by the car and house-fire calls. */
export const FIRE_TANK_CAPACITY_L = 4_000;
export const FIRE_NOZZLE_FLOW_LPS = 250 / 60;
export const HYDRANT_REFILL_FLOW_LPS = 25;

/** Consumption and refill clamp to the tank capacity and ignore invalid time steps. */
export function consumeFireWater(level: number, seconds: number): number {
  if (!Number.isFinite(level) || !Number.isFinite(seconds)) return 0;
  return Math.max(0, Math.min(FIRE_TANK_CAPACITY_L, level) - Math.max(0, seconds) * FIRE_NOZZLE_FLOW_LPS);
}

export function refillFireWater(level: number, seconds: number): number {
  if (!Number.isFinite(level) || !Number.isFinite(seconds)) return 0;
  return Math.min(FIRE_TANK_CAPACITY_L, Math.max(0, level) + Math.max(0, seconds) * HYDRANT_REFILL_FLOW_LPS);
}
