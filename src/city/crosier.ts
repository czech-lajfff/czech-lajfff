import * as THREE from 'three';
import { mergeParts, part } from '../attractions/common';

/** od dlaně k zemi (m) při měřítku 1 */
export const CROSIER_DOWN = 1.13;
/** Mikulášova berla: hůl se zlatou spirálou. Počátek je v dlani v póze „drží předmět“, dole stojí na zemi (na výšku se roztáhne podle dlaně). */
export function crosierGeometry(): THREE.BufferGeometry {
  const up = 0.62, down = CROSIER_DOWN, gold = '#c79a3c', parts = [part(new THREE.CylinderGeometry(0.0125, 0.0125, up + down, 7), { color: '#6b4a2c', pos: [0, (up - down) / 2, 0] })];
  for (const y of [up, up - 0.06, -down + 0.02]) parts.push(part(new THREE.SphereGeometry(0.02, 8, 5), { color: gold, pos: [0, y, 0] }));
  // závit se stáčí dopředu a dovnitř
  const turns = Array.from({ length: 20 }, (_, i) => { const v = i / 19, a = Math.PI - v * Math.PI * 3.1, r = 0.085 * (1 - 0.78 * v); return new THREE.Vector3(0, up + 0.1 + Math.sin(a) * r, 0.085 + Math.cos(a) * r - 0.02 * v); });
  parts.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, up, 0), ...turns]), 34, 0.0115, 6), { color: gold }));
  return mergeParts(parts);
}
