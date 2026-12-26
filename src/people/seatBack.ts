import { BODIES, proportions } from './archetypes';

/** opěradlo za sedícím: vzdálenost od středu sedadla (m) ve výšce `y` nad ním a sklon dozadu (rad) */
export interface SeatBack { z: number; y: number; tilt: number }
export const SEAT_BACKS: Record<'coach' | 'metro', SeatBack> = { coach: { z: 0.205, y: 0.275, tilt: 0.13 }, metro: { z: 0.2325, y: 0.24, tilt: 0.16 } };

const bodies = BODIES.map(proportions);

/** Sklon od pánve po lopatky. Od přední plochy opěradla necháme 5 mm na látku. */
export function seatLean(body: number, scale: number, metro: boolean): number {
  const p = bodies[body], back = metro ? SEAT_BACKS.metro : SEAT_BACKS.coach;
  const rise = (p.chestY - p.hipY) * scale;
  const depth = back.z + (rise + 0.15 * p.kneeY * scale - back.y) * Math.tan(back.tilt);
  return Math.max(0, (depth - 0.005 - (p.chestD - p.chestZ) * scale) / rise);
}
