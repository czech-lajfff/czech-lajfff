/** Krátká předpověď střetu chodce s hráčem; všechny rozměry jsou v metrech a rychlosti v m/s. */
export interface PedestrianMotion { x: number; y: number; z: number; vx: number; vz: number }
export interface PlayerMotion { x: number; y: number; z: number; vx: number; vz: number }

const PLAYER_REACTION_RANGE = 15;
/** Decision + execution window (2.2 s leaves margin for ~0.2 s decision and a ~1.5 s step). */
const PLAYER_DODGE_TIME = 2.2;
const PLAYER_DODGE_CLEARANCE = 1.35;
const PLAYER_CONTACT_DISTANCE = 0.74;
export const PLAYER_DODGE_SPEED = 0.8;
export const PLAYER_MIN_SPEED = 0.8;

export interface PlayerThreat {
  action: 'dodge' | 'contact';
  time: number;
  distance: number;
  normalX: number;
  normalZ: number;
  closingSpeed: number;
}

/** Předpověď nejbližšího přiblížení dvou chodců; stojící hráč ani odcházející hráč nereagují. */
export function playerThreat(ped: PedestrianMotion, player: PlayerMotion): PlayerThreat | null {
  const rx = ped.x - player.x, rz = ped.z - player.z;
  const d2 = rx * rx + rz * rz;
  if (d2 > PLAYER_REACTION_RANGE * PLAYER_REACTION_RANGE || Math.abs(ped.y - player.y) > 1.8) return null;

  const pv2 = player.vx * player.vx + player.vz * player.vz;
  if (pv2 < PLAYER_MIN_SPEED * PLAYER_MIN_SPEED) return null;
  const rvx = ped.vx - player.vx, rvz = ped.vz - player.vz;
  const rv2 = rvx * rvx + rvz * rvz;
  const time = rv2 < 1e-8 ? 0 : Math.max(0, Math.min(PLAYER_DODGE_TIME, -(rx * rvx + rz * rvz) / rv2));
  const cx = rx + rvx * time, cz = rz + rvz * time;
  const distance = Math.hypot(cx, cz);
  const currentDistance = Math.sqrt(d2);
  const normalLength = currentDistance > 0.05 ? currentDistance : Math.sqrt(pv2);
  const normalX = currentDistance > 0.05 ? rx / normalLength : player.vx / normalLength;
  const normalZ = currentDistance > 0.05 ? rz / normalLength : player.vz / normalLength;
  const closingSpeed = -(rvx * normalX + rvz * normalZ);
  if (closingSpeed < 0.35) return null;

  if (currentDistance <= PLAYER_CONTACT_DISTANCE && closingSpeed >= 0.6) {
    return { action: 'contact', time: 0, distance: currentDistance, normalX, normalZ, closingSpeed };
  }
  if (time <= PLAYER_DODGE_TIME && distance <= PLAYER_DODGE_CLEARANCE) {
    return { action: 'dodge', time, distance, normalX, normalZ, closingSpeed };
  }
  return null;
}

/** Krátké odsunutí při kontaktu; síla roste s uzavírací rychlostí, ale nikdy nejde o sražení či zranění. */
export function shoveVelocity(threat: PlayerThreat): { x: number; z: number; duration: number } {
  const speed = Math.max(0.9, Math.min(3, 0.65 + threat.closingSpeed * 0.55));
  return {
    x: threat.normalX * speed,
    z: threat.normalZ * speed,
    duration: Math.max(0.55, Math.min(0.82, 0.52 + threat.closingSpeed * 0.06)),
  };
}
