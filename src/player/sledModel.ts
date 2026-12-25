import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';

export const SLED_SEAT_Y = 0.255;
export const SLED_SEAT_Z = -0.23;

/** Jeden mesh, jeden materiál s barvou vrcholů. Bez samostatného stínového průchodu. */
export function makeSled(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, l: number, x: number, y: number, z: number, pitch: number, rgb: number) => {
    const g = new THREE.BoxGeometry(w, h, l).rotateX(pitch).translate(x, y, z);
    const color = new THREE.Color(rgb), count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  for (const x of [-0.203, 0.203]) {
    // Jasanové lyžiny, ocelové pásky a zvednuté špičky.
    box(0.048, 0.047, 1.0, x, 0.034, -0.073, 0, 0x9a582b);
    box(0.052, 0.009, 1.0, x, 0.008, -0.073, 0, 0x434a54);
    box(0.048, 0.047, 0.20, x, 0.078, 0.513, -0.47, 0x9a582b);
    box(0.05, 0.17, 0.055, x, 0.13, -0.4, -0.17, 0xa36938);
    box(0.05, 0.17, 0.055, x, 0.13, 0.27, 0.17, 0xa36938);
  }
  for (const z of [-0.4, 0.27]) box(0.49, 0.042, 0.065, 0, 0.218, z, 0, 0x8e5028);
  for (let i = -2; i <= 2; i++) {
    box(0.079, 0.025, 0.81, i * 0.089, SLED_SEAT_Y - 0.0125, -0.063, 0, i % 2 ? 0xc98d51 : 0xb57740);
  }
  const geo = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  applyLampLight(mat, 'object');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sled';
  mesh.receiveShadow = true;
  return mesh;
}
