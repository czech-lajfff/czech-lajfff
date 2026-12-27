import { BODIES, proportions } from './archetypes';
import { SIT_LEGS } from './rig';

/** opěradlo za sedícím: vzdálenost od středu sedadla (m) ve výšce `y` nad ním a sklon dozadu (rad) */
export interface SeatBack { z: number; y: number; tilt: number }
/** sedadlo ve voze má i výšku horní plochy sedáku nad podlahou (m) */
export interface CabinSeatBack extends SeatBack { top: number }
export const SEAT_BACKS: Record<'coach' | 'metro', CabinSeatBack> = { coach: { z: 0.205, y: 0.275, tilt: 0.13, top: 0.465 }, metro: { z: 0.2325, y: 0.24, tilt: 0.16, top: 0.46 } };
/**
 * Výška počátku sedící postavy (počátek je na zemi pod pánví): sedák postavy (`seatHeight` těla) na horní ploše
 * sedadla. Vysoké postavě by chodidla zajela pod podlahu: počátek je nejvýš 2 cm pod podlahou, sedák pak zůstane
 * o zbytek nad sedadlem (u sedadel ve výšce 0,46 m k tomu nedojde: nejvyšší muž má sedák 0,47 m).
 */
export function seatedY(top: number, bodySeat: number): number {
  // Na hraně náplavky je sedák v úrovni dlažby a nohy visí přes okraj.
  return top === 0 ? -bodySeat : Math.max(-0.02, top - bodySeat);
}

const bodies = BODIES.map(proportions);

/**
 * Amplituda sedící jednoduché postavy (`SIT_LEGS`), která má počátek o `y` (m) nad podlahou: stehna se skloní právě tak, aby chodidla
 * stála na podlaze jako vestoje. Dětem nohy visí (0 = póza beze změny).
 */
export function seatLegs(body: number, scale: number, y: number): number {
  const p = bodies[body];
  return BODIES[body].kind === 'child' ? 0 : 1.5 - Math.acos(y / ((p.hipY - p.kneeY) * scale)) - SIT_LEGS;
}

/** Sklon od pánve po lopatky. Od přední plochy opěradla necháme 5 mm na látku. */
export function seatLean(body: number, scale: number, metro: boolean): number {
  const p = bodies[body], back = metro ? SEAT_BACKS.metro : SEAT_BACKS.coach;
  const rise = (p.chestY - p.hipY) * scale;
  const depth = back.z + (rise + 0.15 * p.kneeY * scale - back.y) * Math.tan(back.tilt);
  return Math.max(0, (depth - 0.005 - (p.chestD - p.chestZ) * scale) / rise);
}
