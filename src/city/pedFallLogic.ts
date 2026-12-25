/** Čistá logika pádu chodce po silném střetu; rychlosti jsou v m/s, časy v sekundách. */
export const MAX_PED_RAGDOLLS = 3;
const PLAYER_KNOCKDOWN_SPEED = 5.2;
const TWO_WHEEL_KNOCKDOWN_SPEED = 3.2;
const SLOW_CAR_KNOCKDOWN_MAX = 15 / 3.6;
export const PED_FALL_SECONDS = 0.34;
export const PED_DOWN_UNTIL = 1.30;
export const PED_GETUP_SECONDS = 2.45;
export const PED_FALL_TOTAL = PED_DOWN_UNTIL + PED_GETUP_SECONDS;
export const PED_IMPACT_COOLDOWN = PED_FALL_TOTAL + 0.8;
export const PED_FALL_RADIUS = 0.35;
export const PED_FALL_PLAYER_DAMPING = 0.38;
export const PED_FALL_BLOCK_RADIUS = 0.25;
export const PED_FALL_PLAYER_RADIUS = 0.31;
export const PED_FALL_REACTION_SECONDS = 0.72;
export const PED_FALL_RETURN_SPEED = 1.2;

export type PedFallStage = 'fall' | 'down' | 'getup' | 'done';

export interface PedestrianHitbox { x: number; y: number; z: number }
export interface VehicleHitbox {
  x: number; y: number; z: number; fx: number; fz: number;
  speed: number; halfLength: number; halfWidth: number;
}

export function playerImpactKnocksDown(closingSpeed: number): boolean {
  return closingSpeed >= PLAYER_KNOCKDOWN_SPEED;
}

/** Kolo a koloběžka mohou srazit při rychlosti jízdy; auto jen při pomalém kontaktu. */
export function vehicleImpactKnocksDown(speed: number, halfLength: number, halfWidth: number): boolean {
  const v = Math.abs(speed);
  if (halfLength <= 1.6 && halfWidth <= 0.65) return v >= TWO_WHEEL_KNOCKDOWN_SPEED;
  return v >= 0.8 && v <= SLOW_CAR_KNOCKDOWN_MAX;
}

/** Překryv celé šířky postavy s otočeným půdorysem vozidla, nikoli jen vzdálenost jeho středu. */
export function vehicleTouchesPedestrian(ped: PedestrianHitbox, vehicle: VehicleHitbox): boolean {
  if (Math.abs(ped.y - vehicle.y) > 1.55) return false;
  const dx = ped.x - vehicle.x, dz = ped.z - vehicle.z;
  const along = dx * vehicle.fx + dz * vehicle.fz;
  const side = dx * vehicle.fz - dz * vehicle.fx;
  return Math.abs(along) <= vehicle.halfLength + PED_FALL_RADIUS
    && Math.abs(side) <= vehicle.halfWidth + PED_FALL_RADIUS;
}

export function pedestrianFallStage(elapsed: number): PedFallStage {
  if (elapsed < PED_FALL_SECONDS) return 'fall';
  if (elapsed < PED_DOWN_UNTIL) return 'down';
  if (elapsed < PED_FALL_TOTAL) return 'getup';
  return 'done';
}

/** Poměr vodorovné pózy: 0 = stojí, 1 = leží. */
export function pedestrianFallLean(elapsed: number): number {
  const stage = pedestrianFallStage(elapsed);
  if (stage === 'fall') return Math.min(1, Math.max(0, elapsed / PED_FALL_SECONDS));
  if (stage === 'down') return 1;
  if (stage === 'getup') return 1 - (elapsed - PED_DOWN_UNTIL) / PED_GETUP_SECONDS;
  return 0;
}

/** Směr, kterým trup padá: lokální osa +z míří od zdroje střetu. */
export function fallHeading(nx: number, nz: number, fallback: number): number {
  return Math.hypot(nx, nz) < 1e-5 ? fallback : Math.atan2(nx, nz);
}

/** Krátký odrazový impuls pro kostru, omezený tak, aby tělo zůstalo v pěším okolí. */
export function pedestrianFallVelocity(nx: number, nz: number, closingSpeed: number): { x: number; y: number; z: number } {
  const len = Math.hypot(nx, nz) || 1;
  const speed = Math.min(3, Math.max(0.7, closingSpeed * 0.36));
  return { x: (nx / len) * speed, y: 0.45, z: (nz / len) * speed };
}

/** Contact with a parallel body capsule on the ground, projected in the horizontal plane. */
export function fallenPedestrianContact(
  x: number, z: number, ax: number, az: number, bx: number, bz: number, radius: number,
): { x: number; z: number; nx: number; nz: number } | null {
  const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz;
  const u = length2 > 1e-6 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
  const cx = ax + u * dx, cz = az + u * dz;
  const gap = Math.hypot(x - cx, z - cz);
  if (gap >= radius) return null;
  const inv = 1 / Math.sqrt(Math.max(length2, 1e-6));
  const nx = gap > 1e-5 ? (x - cx) / gap : length2 > 1e-6 ? -dz * inv : 1;
  const nz = gap > 1e-5 ? (z - cz) / gap : dx * inv;
  return { x: cx + nx * radius, z: cz + nz * radius, nx, nz };
}
