import { clamp01, pointInRing } from '../core/util';
import type { BuildingInfo } from '../world/Buildings';

type Point = { x: number; z: number };

/** Práh na stěně vyříznutého průchodu, na straně provozovny. Stranu chodby
 * ověří volající proti kolizi. Pro dva sousední obchody zkusíme i místo vedle. */
export function passageDoors(poi: Point, buildings: readonly Pick<BuildingInfo, 'rec' | 'passage'>[]) {
  const candidates: (Point & { distance: number; id: number })[] = [];
  for (const { rec, passage } of buildings) {
    if (!passage || !pointInRing(poi.x, poi.z, rec.p)) continue;
    for (const { a, b } of passage.walls) {
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < .8) continue;
      const t = clamp01(((poi.x - a[0]) * dx + (poi.z - a[1]) * dz) / (length * length));
      const x = a[0] + dx * t, z = a[1] + dz * t;
      if (Math.hypot(poi.x - x, poi.z - z) > 5) continue;
      for (const shift of [0, 1.6, -1.6, 3.2, -3.2]) {
        if (length * t + shift < .35 || length * t + shift > length - .35) continue;
        for (const side of [.7, -.7]) {
          const px = x + (shift * dx + side * dz) / length, pz = z + (shift * dz - side * dx) / length;
          candidates.push({ x: px, z: pz, distance: Math.hypot(px - poi.x, pz - poi.z), id: rec.id });
        }
      }
    }
  }
  return candidates.sort((a,b) => a.distance - b.distance || a.id - b.id || a.x - b.x || a.z - b.z);
}
