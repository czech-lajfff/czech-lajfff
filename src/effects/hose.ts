// Vržený proud k zadanému cíli; stejnou rovnici používá vertex shader kapek.
export interface Vec {
  x: number;
  y: number;
  z: number;
}
export const gravity = 9.81;
export function trajectory(from: Vec, target: Vec, ground: (x: number, z: number) => number, stopAtTarget = false) {
  const dx = target.x - from.x,
    dz = target.z - from.z;
  const duration = Math.max(0.18, Math.hypot(dx, dz) / 17);
  const velocity = { x: dx / duration, y: (target.y - from.y) / duration + (gravity * duration) / 2, z: dz / duration };
  if (stopAtTarget) return { velocity, flight: duration, impact: { x: target.x, y: target.y, z: target.z } };
  const at = (t: number) => ({
    x: from.x + velocity.x * t,
    y: from.y + velocity.y * t - (gravity * t * t) / 2,
    z: from.z + velocity.z * t,
  });
  // První průsečík se svahem, nikoli koncový bod ve vzduchu.
  for (let t = 0.04; t <= 6; t += 0.04) {
    const p = at(t);
    if (p.y > ground(p.x, p.z)) continue;
    let lo = t - 0.04,
      hi = t;
    for (let i = 0; i < 8; i++) {
      const m = (lo + hi) / 2,
        q = at(m);
      if (q.y > ground(q.x, q.z)) lo = m;
      else hi = m;
    }
    return { velocity, flight: hi, impact: at(hi) };
  }
  return { velocity, flight: 6, impact: null };
}

/** Poloměr zasažené plochy roste s intenzitou; okraj proud ochlazuje pomaleji. */
export const spreadRadius = (intensity: number, age = 4) =>
  0.45 + Math.min(1, Math.max(0, age / 4)) * 1.65 * Math.sqrt(Math.max(0, intensity));
/** doba, za kterou proud do středu uhasí plný oheň, když ji zásah neurčí jinak */
export const DEFAULT_KNOCKDOWN = 1 / 0.65;
export function extinguish(intensity: number, distance: number, seconds: number, age = 4) {
  const overlap = Math.max(0, 1 - distance / spreadRadius(intensity, age));
  return Math.max(0, intensity - seconds * overlap / DEFAULT_KNOCKDOWN);
}
