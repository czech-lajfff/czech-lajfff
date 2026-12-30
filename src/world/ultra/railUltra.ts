// Kolejnice na mostech v Ultra: pás hlavy široký 8 cm se rozšíří na kolejnici se žlábkem (13,5 cm) v ose koleje
// jako v ulici. Alfa barvy vrcholu nese vzdálenost od osy koleje, podle ní bridgeSurface.ts kreslí stejný vzorec
// jako zem (groundShader.ts). Geometrie se přepisuje na místě v dávce mostů a při odchodu z Ultry se vrátí.
import * as THREE from 'three';
import { HalfArray, toHalf } from '../halfArray';

/** střed kolejnice od osy koleje a její šířka (m) */
export const RAIL_CENTRE = 0.699, RAIL_WIDTH = 0.135;
/** alfa = 0,5 + (vzdálenost od osy − RAIL_CENTRE) · RAIL_ALPHA_SCALE; ostatní plochy mostů mají alfu 1 */
export const RAIL_ALPHA_SCALE = 3;

/** strana od osy koleje a dosavadní vzdálenost středu pásu od ní v každém příčném řezu */
export interface RailTag { side: -1 | 1; off: readonly number[] }
/** vrcholy kolejnice v jedné geometrii dávky: dvojice (nižší, vyšší odsazení) po řezech */
export interface RailRange extends RailTag { id: number; from: number }

/** rozšíří pásy v dávce; vrací uložené polohy pro `restoreRails` */
export function widenRails(mesh: THREE.BatchedMesh, ranges: readonly RailRange[]): Float32Array[] {
  const position = mesh.geometry.attributes.position as THREE.BufferAttribute, color = mesh.geometry.attributes.color as THREE.BufferAttribute;
  const p = position.array as Float32Array;
  return ranges.map((r) => {
    const start = mesh.getGeometryRangeAt(r.id)!.vertexStart + r.from, count = r.off.length * 2;
    const saved = p.slice(start * 3, (start + count) * 3);
    r.off.forEach((off, k) => {
      const a = (start + 2 * k) * 3, b = a + 3;
      const dx = p[b] - p[a], dz = p[b + 2] - p[a + 2], l = Math.hypot(dx, dz);
      if (!l) return;
      const ux = dx / l, uz = dz / l, shift = r.side * (off - RAIL_CENTRE), half = RAIL_WIDTH / 2;
      const cx = (p[a] + p[b]) / 2 - ux * shift, cz = (p[a + 2] + p[b + 2]) / 2 - uz * shift;
      p[a] = cx - ux * half; p[a + 2] = cz - uz * half;
      p[b] = cx + ux * half; p[b + 2] = cz + uz * half;
      // nižší odsazení je na straně +1 blíž k ose, na straně −1 dál od ní
      setAlpha(color, start + 2 * k, 0.5 - r.side * half * RAIL_ALPHA_SCALE);
      setAlpha(color, start + 2 * k + 1, 0.5 + r.side * half * RAIL_ALPHA_SCALE);
    });
    changed(position, color, start, count);
    return saved;
  });
}

export function restoreRails(mesh: THREE.BatchedMesh, ranges: readonly RailRange[], saved: readonly Float32Array[]): void {
  const position = mesh.geometry.attributes.position as THREE.BufferAttribute, color = mesh.geometry.attributes.color as THREE.BufferAttribute;
  ranges.forEach((r, i) => {
    const start = mesh.getGeometryRangeAt(r.id)!.vertexStart + r.from, count = r.off.length * 2;
    (position.array as Float32Array).set(saved[i], start * 3);
    for (let v = start; v < start + count; v++) setAlpha(color, v, 1);
    changed(position, color, start, count);
  });
}

function setAlpha(color: THREE.BufferAttribute, vertex: number, value: number): void {
  if (color.array instanceof HalfArray) color.array[vertex * 4 + 3] = toHalf(value);
  else color.setW(vertex, value);
}

function changed(position: THREE.BufferAttribute, color: THREE.BufferAttribute, start: number, count: number): void {
  position.addUpdateRange(start * 3, count * 3); position.needsUpdate = true;
  color.addUpdateRange(start * 4, count * 4); color.needsUpdate = true;
}
