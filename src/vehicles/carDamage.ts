// Deterministic collision damage for car visuals. No simulation or renderer state lives here.
import type { CarSpec } from './carSpecs';

export interface CarDamageState {
  /** Local model-space dent centre (x left, y up, z forward). */
  x: number; y: number; z: number;
  /** Local outward surface normal at the impact point. */
  nx: number; ny: number; nz: number;
  depth: number;
  radius: number;
  /** Bit 0–3: front left/right, rear left/right. */
  brokenMask: number;
  /** Serious impact; hazards illuminate once the car comes to a stop. */
  hazards: boolean;
  strength: number;
  lastImpact: number;
}

export interface CarImpact {
  severity: number;
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function createCarDamage(): CarDamageState {
  return { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1, depth: 0, radius: 0.5, brokenMask: 0, hazards: false, strength: 0, lastImpact: 0 };
}

/** Local lamp bit, with the same order as CarSpec.lights (front pair, then rear pair). */
export function carLampBroken(damage: Pick<CarDamageState, 'brokenMask'> | undefined, index: number): boolean {
  return !!damage && index >= 0 && index < 4 && (damage.brokenMask & (1 << index)) !== 0;
}

/**
 * Record a collision whose horizontal normal points outward from the struck car.
 * Damage is gradual: low-speed contact makes a shallow dent, while only a harder impact breaks a nearby lamp
 * or arms the stopped vehicle's hazard lights. The dominant normal selects the front/rear or side impact zone.
 */
export function recordCarImpact(
  damage: CarDamageState,
  spec: CarSpec,
  speed: number,
  worldNx: number,
  worldNz: number,
  heading: number,
  contact?: { x: number; z: number },
): CarImpact | null {
  const impactSpeed = Math.abs(speed);
  if (!Number.isFinite(impactSpeed) || impactSpeed < 4) return null;
  const severity = clamp((impactSpeed - 3) / 13, 0, 1);
  let length = Math.hypot(worldNx, worldNz);
  if (!Number.isFinite(length) || length < 1e-4) {
    worldNx = Math.sin(heading);
    worldNz = Math.cos(heading);
    length = Math.hypot(worldNx, worldNz) || 1;
  }
  worldNx /= length; worldNz /= length;

  const c = Math.cos(heading), s = Math.sin(heading);
  const nx = worldNx * c - worldNz * s;
  const nz = worldNx * s + worldNz * c;
  const frontRear = Math.abs(nz) >= Math.abs(nx);
  const x = contact && frontRear
    ? clamp(contact.x * c - contact.z * s, -spec.width / 2, spec.width / 2)
    : frontRear
    ? clamp(nx * spec.width * 0.28, -spec.width * 0.38, spec.width * 0.38)
    : Math.sign(nx || 1) * (spec.width / 2 - 0.035);
  const z = frontRear
    ? Math.sign(nz || 1) * (spec.length / 2 - 0.04)
    : contact
      ? clamp(contact.x * s + contact.z * c, -spec.length / 2, spec.length / 2)
      : clamp(nz * spec.length * 0.34, -spec.length * 0.38, spec.length * 0.38);
  const y = clamp(spec.shape.sill + (Math.max(spec.shape.nose, spec.shape.tail) - spec.shape.sill) * 0.58, 0.34, 1.35);

  damage.strength = 1 - (1 - damage.strength) * (1 - severity * 0.72);
  damage.depth = (frontRear ? 0.46 : 0.28) * damage.strength;
  // Širší, mělká promáčklina zasáhne i řídké vrcholy kapoty a předního skla.
  damage.radius = 0.58 + damage.strength;
  if (severity >= damage.lastImpact) {
    damage.x = x; damage.y = y; damage.z = z;
    damage.nx = nx; damage.ny = 0; damage.nz = nz;
    damage.lastImpact = severity;
  }

  if (severity >= 0.48) {
    let bit = 0, nearest = Infinity;
    for (const [i, lamp] of [...spec.lights.head, ...spec.lights.tail].entries()) {
      const d = Math.hypot(lamp[0] - x, lamp[1] - y, lamp[2] - z);
      if (d < nearest) { nearest = d; bit = i; }
    }
    if (nearest <= 0.42 + severity * 0.65) damage.brokenMask |= 1 << bit;
  }
  if (severity >= 0.34) damage.hazards = true;
  return { severity, x, y, z, nx, ny: 0, nz };
}

