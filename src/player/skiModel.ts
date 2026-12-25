import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';

/** oblouk špičky: poloměr (m), úhel na konci a počet dílů */
const TIP_RADIUS = 0.62, TIP_BEND = 0.62, TIP_STEPS = 7;

/** Unbranded, low-poly cross-country skis and poles. */
export function makeSkiGeometry(): THREE.BufferGeometry {
  // Skluznice z profilu podél lyže: rovná až k vázání a špička zahnutá obloukem; počátek je pod špičkou boty na sněhu.
  const rings = [[-0.87, 0], [0.72, 0], ...Array.from({ length: TIP_STEPS }, (_, i) => {
    const a = (i + 1) / TIP_STEPS * TIP_BEND;
    return [0.72 + Math.sin(a) * TIP_RADIUS, a];
  })];
  const position: number[] = [], index: number[] = [];
  rings.forEach(([z, a], i) => {
    // ke konci se lyže zužuje do kulaté špičky a ztenčuje
    const u = Math.max(0, i - 1) / TIP_STEPS, half = 0.026 * Math.sqrt(Math.max(0.12, 1 - u ** 4)), thick = 0.018 - 0.009 * u;
    const y = 0.007 + (1 - Math.cos(a)) * TIP_RADIUS;
    for (const [x, up] of [[-half, 0], [half, 0], [half, thick], [-half, thick]]) position.push(x, y + Math.cos(a) * up, z - Math.sin(a) * up);
    if (i) for (let k = 0; k < 4; k++) {
      const p = (i - 1) * 4, n = (k + 1) % 4;
      index.push(p + k, p + n, p + 4 + n, p + k, p + 4 + n, p + 4 + k);
    }
  });
  const last = (rings.length - 1) * 4;
  index.push(0, 3, 2, 0, 2, 1, last, last + 1, last + 2, last, last + 2, last + 3);
  const ski = new THREE.BufferGeometry();
  ski.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  ski.setIndex(index);
  const sharp = ski.toNonIndexed(); // hrany lyže zůstanou ostré
  sharp.computeVertexNormals();
  const binding = new THREE.BoxGeometry(0.066, 0.028, 0.13).translate(0, 0.038, 0), flat = binding.toNonIndexed();
  flat.deleteAttribute('uv');
  const geometry = mergeGeometries([sharp, flat])!;
  for (const g of [ski, sharp, binding, flat]) g.dispose();
  return geometry;
}

/** střed madla od středu hole (díl její délky) */
export const POLE_GRIP = 0.44;

export function makeSkiPoleGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.009, 0.014, 1, 6),
    new THREE.CylinderGeometry(0.018, 0.018, 0.13, 6).translate(0, POLE_GRIP, 0),
    // košíček: plný talířek s kulatým okrajem, výš u hole a dolů k okraji
    new THREE.TorusGeometry(0.045, 0.004, 5, 20).rotateX(Math.PI / 2).translate(0, -0.452, 0),
    new THREE.CylinderGeometry(0.014, 0.045, 0.01, 20, 1, true).translate(0, -0.447, 0),
  ];
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return geometry;
}

export function skiEquipmentMaterials(): { ski: THREE.MeshStandardMaterial; pole: THREE.MeshStandardMaterial } {
  const ski = new THREE.MeshStandardMaterial({ color: '#365c70', roughness: 0.72, metalness: 0.06 });
  const pole = new THREE.MeshStandardMaterial({ color: '#41464b', roughness: 0.78, metalness: 0.12 });
  for (const m of [ski, pole]) applyLampLight(m, 'object');
  return { ski, pole };
}
