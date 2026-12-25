import * as THREE from 'three';
import { BONE } from '../../player/avatarPose';
import { geometryId } from './ultraMerge';

/** nejvíc zakloněná a předkloněná hlava ležícího vůči hrudníku (rad) */
const BACK = -0.45, FRONT = 0.4;
/** o kolik se týl do podložky zaboří (m) */
const SINK = 0.003;
/** obrysy podle kůže a ostatních dílů: stejná hlava s toutéž čepicí se počítá jednou a obrys zanikne s kůží dané stavby těla */
const outlines = new WeakMap<THREE.BufferGeometry, Map<string, Float32Array>>();

/**
 * Obrys zadní strany hlavy v předozadní rovině (y, z vůči kosti hlavy): konvexní obal vrcholů kůže, čepice a drdolu,
 * které nese jen kost hlavy. Volné vlasy se pod hlavou slehnou, nepočítají se. `eye` = levé oko v klidové póze.
 */
export function skullOutline(parts: readonly THREE.BufferGeometry[], head: readonly number[], eye: readonly number[]): Float32Array {
  let made = outlines.get(parts[0]);
  if (!made) outlines.set(parts[0], made = new Map());
  const key = parts.map(geometryId).join(), known = made.get(key);
  if (known) return known;
  const points: [number, number][] = [];
  for (const g of parts) {
    const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
    for (const i of new Set<number>(g.getIndex()!.array)) {
      if (p.getZ(i) > eye[2] - 0.05) continue;
      let w = 0;
      for (let c = 0; c < 4; c++) if (bone.getComponent(i, c) === BONE.HEAD) w += weight.getComponent(i, c);
      if (w > 0.95) points.push([p.getY(i) - head[1], p.getZ(i) - head[2]]);
    }
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // stačí zadní (dolní) polovina obalu
  const hull: [number, number][] = [];
  for (const q of points) {
    for (let n = hull.length; n > 1; n--) {
      const [a, b] = [hull[n - 2], hull[n - 1]];
      if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
      hull.pop();
    }
    hull.push(q);
  }
  const outline = new Float32Array(hull.flat());
  made.set(key, outline);
  return outline;
}

/** výška nejnižšího místa obrysu nad kostí hlavy při celkovém sklonu `tilt` (rad kolem osy x, −π/2 = naznak) */
export function skullLow(outline: Float32Array, tilt: number): number {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  let low = Infinity;
  for (let i = 0; i < outline.length; i += 2) low = Math.min(low, outline[i] * c - outline[i + 1] * s);
  return low;
}

/** Natočení hlavy vůči trupu skloněnému o `lean`, při kterém týl leží na podložce o `drop` níž, než je kost hlavy. */
export function headAngle(outline: Float32Array, drop: number, lean: number): number {
  let lo = BACK, hi = FRONT;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    if (skullLow(outline, lean + mid) + drop > -SINK) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}
