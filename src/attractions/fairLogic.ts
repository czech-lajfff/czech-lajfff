/** Short, generic family-coaster loop for the fairground; it is not a copy of a named operator's ride. */
import { wrap } from '../core/util';
export const FAIR_COASTER_PRICE = 180;
/** Seconds in the ride scene for one compact circuit (gameplay estimate; the fair does not publish a ride time). */
export const FAIR_COASTER_RIDE_SECONDS = 25;
/** jízda na koni: skutečné kolotoče jezdí asi půldruhé až tři minuty (odhad), sesednout jde dřív */
export const FAIR_CAROUSEL_RIDE_SECONDS = 95;
/** řetízkový kolotoč včetně rozjezdu a dojezdu (odhad) */
export const FAIR_SWING_RIDE_SECONDS = 85;
/** ruské kolo: dvě otáčky (odhad), vystoupit jde dřív */
export const FAIR_WHEEL_RIDE_SECONDS = 156;
export const FAIR_COASTER_RADIUS_X = 30;
export const FAIR_COASTER_RADIUS_Z = 18;

/** volná travnatá plocha severozápadně od Průmyslového paláce (lokální souřadnice podle OSM) */
export const FAIR_CENTER = { x: 400, z: -2235 };
/** okruh horské dráhy na sousední louce jihozápadně od středu pouti */
export const FAIR_COASTER_CENTER = { x: FAIR_CENTER.x - 85, z: FAIR_CENTER.z + 20 };
/** středy ostatních atrakcí */
export const FAIR_RIDES = {
  wheel: { x: FAIR_CENTER.x - 25, z: FAIR_CENTER.z - 10 },
  carousel: { x: FAIR_CENTER.x + 12, z: FAIR_CENTER.z + 8 },
  // sedačky létají 9,8 m od osy: ohrada se nesmí dotknout kolotoče, bud ani parkové cesty na východě
  swing: { x: FAIR_CENTER.x + 3, z: FAIR_CENTER.z - 15 },
} as const;
/** dřevěné boudy čelem do středu pouti */
export function fairStalls(): { x: number; z: number; heading: number }[] {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2, r = 42 + (i % 2) * 4, x = FAIR_CENTER.x + Math.cos(a) * r, z = FAIR_CENTER.z + Math.sin(a) * r * 0.7;
    return { x, z, heading: Math.atan2(FAIR_CENTER.x - x, FAIR_CENTER.z - z) };
  });
}

const TAU = Math.PI * 2;
const BASE_HEIGHT = 2.2;
const HILL_HEIGHT = 5.8;
const TANGENT_STEP = 0.0005;

export interface CoasterPose {
  x: number;
  y: number;
  z: number;
  /** Heading in radians; local +Z follows the track. */
  yaw: number;
  /** Positive when the train is climbing. */
  pitch: number;
  /** Gentle banking through turns. */
  bank: number;
}

function headingAt(progress: number): number {
  const angle = wrap(progress, 1) * TAU;
  return Math.atan2(FAIR_COASTER_RADIUS_X * Math.cos(angle), FAIR_COASTER_RADIUS_Z * Math.sin(angle));
}

function angleDiff(a: number, b: number): number {
  return ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
}

/** World-space train pose at one normalized lap position, shared by the visible train and ride camera. */
export function coasterPose(progress: number, centerX: number, centerZ: number, groundY: number): CoasterPose {
  const u = wrap(progress, 1);
  const angle = u * TAU;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const x = centerX + FAIR_COASTER_RADIUS_X * sin;
  const z = centerZ - FAIR_COASTER_RADIUS_Z * cos;
  // The station stays close to the ground; the far side of the loop is one modest lift hill.
  const y = groundY + BASE_HEIGHT + HILL_HEIGHT * (1 - cos) / 2;
  const dx = FAIR_COASTER_RADIUS_X * cos, dy = HILL_HEIGHT * sin / 2, dz = FAIR_COASTER_RADIUS_Z * sin;
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  const bank = Math.max(-0.18, Math.min(0.18, angleDiff(
    headingAt(u - TANGENT_STEP),
    headingAt(u + TANGENT_STEP),
  ) * 18));
  return { x, y, z, yaw, pitch, bank };
}
