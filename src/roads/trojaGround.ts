import type { RoadRec } from '../data/types';

// Pod Lisem překrývá prvních 7,5 m za mostem asfaltový nájezd trojaApproach.
// Stejný řez pro síť i kulatý konec malby (poloměr včetně krajnice 7 m).
export function trojaGround(r: RoadRec): RoadRec {
  if (r.id !== 173751819 && r.id !== 352734697) return r;
  const p = r.p.slice(), start = r.id === 173751819;
  const i = start ? 0 : p.length - 2, j = start ? 2 : i - 2;
  const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], length = Math.hypot(dx, dz);
  if (length <= 7) return r;
  p[i] += 7 * dx / length;
  p[i + 1] += 7 * dz / length;
  return { ...r, p };
}

// Stopčára odvozená ze silničního grafu leží 3,53 m před koncem mostu.
// Kreslí ji přímo pás vozovky na desce, nikoli síť na dně podjezdu.
export const trojaStopDistance = 3.53;
export const trojaBridgeStop = (s: { x: number; z: number }) => Math.hypot(s.x - 1026.2, s.z + 2899.5) < 1;
