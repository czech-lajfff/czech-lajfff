import { Vector3 } from 'three';
import type { Landmark } from '../data/landmarks';
import type { BuildingRec } from '../data/types';
import { pointInRing } from '../core/util';

/** U věží a chrámů může být špička mimo střed. Použijeme i půdorysy,
 * které vlastní model v kolizích nahradil. Výška dronu má přednost. */
export function photoAxisHeight(lm: Pick<Landmark, 'kind' | 'photoHeight' | 'viewHeight'>,
  x: number, z: number, nearby: () => readonly BuildingRec[]): number | undefined {
  if (lm.photoHeight !== undefined) return lm.photoHeight;
  if (lm.viewHeight === undefined && lm.kind !== 'church') return undefined;
  let height = Math.max(12, lm.viewHeight ?? 0);
  for (const { p, h } of nearby()) {
    if (h <= height) continue;
    if (pointInRing(x, z, p)) { height = h; continue; }
    for (let i = 0; i < p.length; i += 2) {
      if ((p[i] - x) ** 2 + (p[i + 1] - z) ** 2 <= 16 ** 2) { height = h; break; }
    }
  }
  return height;
}

/** Původní bod určuje dosah, toleranci i váhu vzdálenosti. Jen úhel měříme
 * k nejlépe zaměřené části svislice. Souřadnice paty jsou relativní ke kameře. */
export function photoScore(fwd: Vector3, x: number, base: number, z: number, range: number,
  photoHeight: number | undefined, axisHeight: () => number | undefined): number {
  const to = new Vector3(x, base + (photoHeight ?? 12), z);
  const d = to.length();
  if (d > range || d < 4) return Infinity;
  const height = axisHeight();
  if (height !== undefined) {
    // Maximum kosinu (dot + fwd.y*y) / sqrt(x² + z² + y²) leží
    // v tomto stacionárním bodě, nebo na jednom z konců úsečky.
    const dot = x * fwd.x + z * fwd.z;
    if (dot > 0) to.y = Math.max(base, Math.min(base + height, fwd.y * (x * x + z * z) / dot));
    else to.y = base + (fwd.y > 0 ? height : 0);
  }
  const angle = fwd.angleTo(to.normalize());
  const tolerance = Math.max(0.15, Math.min(0.5, 28 / d));
  return angle <= tolerance ? angle / tolerance + d / range : Infinity;
}
