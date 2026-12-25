import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLADE_AT } from '../player/tableTennisPose';

let shared: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } | null = null;

const paint = (g: THREE.BufferGeometry, color: string): THREE.BufferGeometry => {
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};

/** Pálka v jednom volání: počátek ve středu rukojeti, list míří k +y (15 × 15,7 cm), červený potah k +z (dlaň), černý k −z. */
export function makePaddle(): THREE.Mesh {
  if (!shared) {
    const disc = (r: number, thick: number, z: number, color: string) => {
      const g = new THREE.CylinderGeometry(r, r, thick, 32);
      g.rotateX(Math.PI / 2); g.scale(1, 0.157 / 0.15, 1); g.translate(0, BLADE_AT, z);
      return paint(g, color);
    };
    const handle = new THREE.BoxGeometry(0.029, 0.1, 0.023, 1, 3, 1), p = handle.getAttribute('position');
    // rukojeť se ke konci mírně rozšiřuje
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 + Math.max(0, -p.getY(i) - 0.01) * 4));
    handle.translate(0, -0.004, 0);
    handle.computeVertexNormals();
    const throat = new THREE.BoxGeometry(0.05, 0.02, 0.0065);
    throat.translate(0, 0.048, 0);
    const parts = [disc(0.075, 0.0065, 0, '#b98655'), disc(0.0735, 0.002, 0.0042, '#bf302b'), disc(0.0735, 0.002, -0.0042, '#24272a'), paint(handle, '#a9743f'), paint(throat, '#b98655')];
    shared = { geometry: mergeGeometries(parts)!, material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }) };
    for (const g of parts) g.dispose();
  }
  const mesh = new THREE.Mesh(shared.geometry, shared.material);
  mesh.name = 'table-tennis-paddle';
  mesh.castShadow = true;
  return mesh;
}
