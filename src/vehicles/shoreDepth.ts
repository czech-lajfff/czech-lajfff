// Hloubka pod trupem malých plavidel. Maska vody má buňky 4 m a šikmý břeh pod ni zasahuje, takže „voda“ v masce
// ještě neznamená, že je v ní loď na hladině. Čistá logika bez three.js; `depth` = hladina minus terén (m).
export type DepthAt = (x: number, z: number) => number;
export interface Hull { fore: number; half: number }
export interface HullSpot { x: number; z: number; heading: number }

/** polovina délky a šířky trupu; kajak a raft jezdí po vlastním profilu kanálu, proto tu nejsou */
export const HULLS: Readonly<Record<string, Hull>> = {
  rowboat: { fore: 1.8, half: 0.75 }, paddleboard: { fore: 1.6, half: 0.4 }, paddle: { fore: 1.5, half: 0.9 }, boat: { fore: 3.3, half: 1.2 },
};
/** hloubka, se kterou plavidlo začíná, a nejmenší, do které smí najet (m) */
export const START_DEPTH = 0.5, DRAFT = 0.3;

/** nejmenší hloubka pod středem, přídí, zádí a boky */
export function hullDepth(depth: DepthAt, at: HullSpot, hull: Hull): number {
  const s = Math.sin(at.heading), c = Math.cos(at.heading);
  let least = depth(at.x, at.z);
  for (const k of [-1, 1]) for (const [along, side] of [[hull.fore, 0], [hull.fore * 0.6, hull.half], [0, hull.half], [-hull.fore * 0.6, hull.half]])
    least = Math.min(least, depth(at.x + (s * along + c * side) * k, at.z + (c * along - s * side) * k));
  return least;
}

/** nejbližší místo do 40 m, kde má celý trup aspoň `START_DEPTH`; null = nikde */
export function deepSpot(depth: DepthAt, at: HullSpot, hull: Hull): { x: number; z: number } | null {
  for (let r = 0; r <= 40; r++) for (let a = 0, n = r ? 24 : 1; a < n; a++) {
    const x = at.x + Math.cos(a / n * Math.PI * 2) * r, z = at.z + Math.sin(a / n * Math.PI * 2) * r;
    if (hullDepth(depth, { x, z, heading: at.heading }, hull) >= START_DEPTH) return { x, z };
  }
  return null;
}

/** Krok plavidla, po kterém trup nenajede na mělčinu: klouže podél břehu, nebo zůstane. Z mělčiny do hloubky smí vždy. */
export function keepAfloat(depth: DepthAt, from: HullSpot, to: HullSpot, hull: Hull): HullSpot {
  const limit = Math.min(DRAFT, hullDepth(depth, from, hull));
  for (const spot of [to, { ...to, heading: from.heading }, { x: to.x, z: from.z, heading: from.heading }, { x: from.x, z: to.z, heading: from.heading }, { x: from.x, z: from.z, heading: to.heading }])
    if (hullDepth(depth, spot, hull) >= limit) return spot;
  return from;
}
