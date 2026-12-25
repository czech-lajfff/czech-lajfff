import * as THREE from 'three';
import type { CarSpec } from './carSpecs';

// Místo dvou kvádrů světlometů dvanáct ploch čtyř svítilen (stejných 24 trojúhelníků).
// Od středu ven: couvací / hlavní / směrová část. +x je vlevo z pohledu řidiče.
export function playerLamps(spec: Pick<CarSpec, 'lights'>) {
  const pos: number[] = [], index: number[] = [];
  for (const front of [true, false]) for (const [x, y, z] of front ? spec.lights.head : spec.lights.tail) {
    for (const [a, b] of [[-0.17, -0.085], [-0.085, 0.075], [0.075, 0.17]]) {
      const i = pos.length / 3, side = Math.sign(x);
      for (const [u, v] of [[a, -0.07], [b, -0.07], [b, 0.07], [a, 0.07]])
        pos.push(x + side * u, y + v, z + (front ? 0.012 : -0.012));
      if ((side > 0) === front) index.push(i,i+1,i+2,i,i+2,i+3);
      else index.push(i,i+2,i+1,i,i+3,i+2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const color = new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3);
  geo.setAttribute('color', color); geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  mesh.name = 'car-lights';
  let last = -1;
  function update(night: boolean, brake: boolean, blink: number, reverse: boolean, hazards = false, brokenMask = 0) {
    const key = Number(night) + 2 * Number(brake) + 4 * (blink + 1) + 12 * Number(reverse) + 48 * Number(hazards) + 96 * brokenMask;
    if (key === last) return;
    last = key;
    for (let q = 0; q < 12; q++) {
      const front = q < 6, side = Math.floor(q / 3) % 2 ? 1 : -1;
      const lamp = (front ? 0 : 2) + (side > 0 ? 1 : 0);
      const broken = (brokenMask & (1 << lamp)) !== 0;
      const amber = q % 3 === 2 && (hazards || blink === side);
      const white = front || (q % 3 === 0 && reverse);
      const r = broken ? 0.035 : amber ? 1 : white ? (!front || night ? 1 : 0.72) : brake ? 1 : night ? 0.53 : 0.16;
      const g = broken ? 0.04 : amber ? 0.34 : white ? r * 0.94 : 0.007;
      const b = broken ? 0.045 : amber ? 0.01 : white ? r * 0.85 : 0.004;
      for (let i = q * 4; i < q * 4 + 4; i++) color.setXYZ(i, r, g, b);
    }
    color.needsUpdate = true;
  }
  update(false, false, 0, false);
  return { mesh, update };
}
