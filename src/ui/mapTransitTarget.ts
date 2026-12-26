import type { Waypoint } from '../activities/Activities';

type Point = { x: number; z: number };
type MapStop = Point & { id?: string; name: string; entrances?: readonly Point[] };
export type MapHit = { radius: number; stop: MapStop } | { radius: number; landmark: readonly number[] };

/** Zásah podle nakresleného tvaru. Při shodě vyhrává poslední kreslená značka. */
export function nearestMapHit(markers: readonly MapHit[], x: number, z: number, scale: number) {
  let hit: MapHit | undefined, distance = Infinity;
  for (const marker of markers) {
    const dx = ('stop' in marker ? marker.stop.x : marker.landmark[0]) - x;
    const dz = ('stop' in marker ? marker.stop.z : marker.landmark[1]) - z;
    const d = Math.hypot(dx, dz);
    const edge = 'stop' in marker ? Math.max(Math.abs(dx), Math.abs(dz)) : d;
    if (edge * scale <= marker.radius && d <= distance) { hit = marker; distance = d; }
  }
  return { hit, distance };
}

export function transitTarget(hit: MapHit | undefined, from: Point): Waypoint | undefined {
  if (!hit || !('stop' in hit)) return;
  const { stop } = hit;
  // U metra je na povrchu přístupný vstup, ne střed stanice.
  const distance = (p: Point) => Math.hypot(p.x - from.x, p.z - from.z);
  const target = stop.entrances?.length
    ? stop.entrances.reduce((a, b) => distance(a) <= distance(b) ? a : b) : stop;
  return { x: target.x, z: target.z, label: stop.name };
}
