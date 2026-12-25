interface Point { x: number; z: number }
/** polovina délky a šířky běžného auta (m) */
const HALF_LENGTH = 2.25, HALF_WIDTH = 0.9;

/** Vzdálenost bodu od obrysu auta na parkovacím stání; uvnitř 0. */
export function besideCar(car: Point & { h: number }, p: Point): number {
  const dx = p.x - car.x, dz = p.z - car.z, s = Math.sin(car.h), c = Math.cos(car.h);
  return Math.hypot(Math.max(0, Math.abs(dx * s + dz * c) - HALF_LENGTH), Math.max(0, Math.abs(dx * c - dz * s) - HALF_WIDTH));
}
