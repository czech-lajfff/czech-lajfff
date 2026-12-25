export type GodGravity = 'earth' | 'mars' | 'moon' | 'zero';

/** Surface gravity for Earth, Mars and the Moon (m/s²). */
export const GOD_GRAVITY: Readonly<Record<GodGravity, number>> = {
  earth: 9.81,
  mars: 3.73,
  moon: 1.62,
  zero: 0,
};

/** Slippery but still controllable surface grip; 1 = normal grip. */
export const GOD_ICE_GRIP = 0.06;

export function isGodGravity(value: unknown): value is GodGravity {
  return value === 'earth' || value === 'mars' || value === 'moon' || value === 'zero';
}

/** Pure planar velocity step; low grip preserves lateral drift and coasting speed. */
export function planarVelocityStep(
  vx: number, vz: number, targetX: number, targetZ: number, response: number, grip: number, dt: number,
): [number, number] {
  const friction = Math.max(0, Math.min(1, grip));
  const speed = Math.hypot(targetX, targetZ);
  const alongDecay = Math.exp(-Math.max(0, response) * dt);
  const lateralDecay = Math.exp(-Math.max(0, response) * friction * dt);
  if (speed < 1e-6) return [vx * lateralDecay, vz * lateralDecay];

  const ux = targetX / speed, uz = targetZ / speed;
  const along = vx * ux + vz * uz;
  const lateralX = vx - ux * along, lateralZ = vz - uz * along;
  const nextAlong = speed + (along - speed) * alongDecay;
  return [ux * nextAlong + lateralX * lateralDecay, uz * nextAlong + lateralZ * lateralDecay];
}

/** Selects the nearest safe point, retaining source order for equal distances. */
export function nearestCandidate<T extends { x: number; z: number }>(
  origin: { x: number; z: number }, candidates: readonly T[], isSafe: (candidate: T) => boolean,
): T | null {
  let best: T | null = null, bestDistance = Infinity;
  for (const candidate of candidates) {
    const dx = candidate.x - origin.x, dz = candidate.z - origin.z;
    const distance = dx * dx + dz * dz;
    if (distance >= bestDistance || !isSafe(candidate)) continue;
    best = candidate;
    bestDistance = distance;
  }
  return best;
}
