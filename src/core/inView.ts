// Vidí kamera místo na silnici? Vozy provozu v záběru do VIEW_GUARD metrů nevznikají ani nemizí (čistá geometrie, bez scény).
import * as THREE from 'three';

/** do této vzdálenosti od kamery (m) by zmizení nebo vznik vozu byly vidět */
export const VIEW_GUARD = 250;
/** o kolik je vůz větší než bod, na který se ptáme (m) */
const BODY = 6;
interface Occluder { viewBlocked(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean }

const inv = new THREE.Quaternion(), v = new THREE.Vector3();

/**
 * Je vůz se středem v (x, y, z) v záběru kamery do `reach` metrů? Dům nebo zeď před ním ho schová, jen když zakryje oba jeho konce.
 */
export function seenByCamera(cam: THREE.PerspectiveCamera, x: number, y: number, z: number, world?: Partial<Occluder> | null, reach = VIEW_GUARD): boolean {
  const { x: cx, y: cy, z: cz } = cam.position, dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
  if (d > reach) return false;
  if (d < BODY) return true;
  v.set(dx, y + 1 - cy, dz).applyQuaternion(inv.copy(cam.quaternion).invert());
  if (v.z > BODY) return false;
  const tan = Math.tan(((cam.fov || 60) * Math.PI) / 360) / (cam.zoom || 1), depth = Math.max(0, -v.z);
  // okraj záběru posunutý o velikost vozu
  if (Math.abs(v.x) > depth * tan * (cam.aspect || 1.78) + BODY || Math.abs(v.y) > depth * tan + BODY) return false;
  if (!world?.viewBlocked) return true;
  const px = (-dz / d) * 2.5, pz = (dx / d) * 2.5;
  return !world.viewBlocked(cx, cy, cz, x + px, y + 1.6, z + pz) || !world.viewBlocked(cx, cy, cz, x - px, y + 1.6, z - pz);
}
