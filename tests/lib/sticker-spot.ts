import * as THREE from 'three';
import type { CarSpec } from '../../src/vehicles/carSpecs';

const DOWN = new THREE.Vector3(0, 0, -1);
/** první zásah čelního skla zepředu ve výšce y a místě x */
export function screenHit(mesh: THREE.Mesh, spec: CarSpec, x: number, y: number): THREE.Intersection | undefined {
  const [hit] = new THREE.Raycaster(new THREE.Vector3(x, y, spec.length), DOWN).intersectObject(mesh);
  return hit && hit.face!.normal.z > 0.2 && hit.point.z > 0 ? hit : undefined;
}
export const glassMesh = (g: THREE.BufferGeometry): THREE.Mesh => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

/** nejnižší a pak nejkrajnější místo vpravo ve směru jízdy (−x), kam se vejde kruh 9 cm s okrajem 1 cm: poloha a normála */
export function stickerSpot(g: THREE.BufferGeometry, spec: CarSpec): number[] | null {
  const mesh = glassMesh(g);
  for (let y = spec.shape.belt; y < spec.shape.roof; y += 0.01)
    for (let x = -spec.width / 2; x < 0; x += 0.01) {
      const c = screenHit(mesh, spec, x, y);
      if (!c) continue;
      const n = c.face!.normal, up = 0.055 * n.z;
      if ([[0.055, 0], [-0.055, 0], [0, up], [0, -up], [0.04, up * 0.7], [-0.04, up * 0.7], [0.04, -up * 0.7], [-0.04, -up * 0.7]].every(([dx, dy]) => screenHit(mesh, spec, x + dx, y + dy)))
        return [c.point.x, c.point.y, c.point.z, n.x, n.y, n.z];
    }
  return null;
}
