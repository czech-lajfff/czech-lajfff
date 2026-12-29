import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { treeOutsideView } from '../../src/world/treeOutside';

const crown = (x: number, y: number, z: number) => new THREE.Vector3(x, y + 9, z);

/** Stejný vzorec jako OUTSIDE v trees.ts: GLSL [2][0] a [2][1] jsou elements[8] a [9]. */
const shaderOutside = (oc: THREE.Vector3, projection: ArrayLike<number>, radius = 14) => {
  const clipX = projection[0] * oc.x + projection[4] * oc.y + projection[8] * oc.z + projection[12];
  const clipY = projection[1] * oc.x + projection[5] * oc.y + projection[9] * oc.z + projection[13];
  const clipW = projection[3] * oc.x + projection[7] * oc.y + projection[11] * oc.z + projection[15];
  const padX = radius * (1 + Math.abs(projection[0]) + Math.abs(projection[8]));
  const padY = radius * (1 + Math.abs(projection[5]) + Math.abs(projection[9]));
  return oc.z > radius || Math.abs(clipX) > clipW + padX || Math.abs(clipY) > clipW + padY;
};

const outside = (camera: THREE.PerspectiveCamera, origin: THREE.Vector3) => {
  const oc = crown(origin.x, origin.y, origin.z).applyMatrix4(camera.matrixWorldInverse);
  return treeOutsideView(oc, camera.projectionMatrix.elements);
};

const visible = (camera: THREE.PerspectiveCamera, origin: THREE.Vector3) => {
  const n = crown(origin.x, origin.y, origin.z).project(camera);
  return n.z > -1 && n.z < 1 && Math.abs(n.x) < 1.15 && n.y > -1.25 && n.y < 1.15;
};

const viewpoint = (shift: number) => {
  const camera = new THREE.PerspectiveCamera(62, 412 / 915, 0.3, 4000);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 98, -40);
  camera.updateMatrixWorld(true);
  if (shift) camera.setViewOffset(camera.aspect, 1, 0, shift, camera.aspect, 1);
  camera.updateProjectionMatrix();
  return camera;
};

describe('strom mimo záběr', () => {
  it('treeOutside.ts dává na mřížce totéž co vzorec shaderu, i s posunem záběru', () => {
    for (const shift of [0, 0.25]) {
      const camera = viewpoint(shift);
      const p = camera.projectionMatrix.elements;
      expect(Math.abs(p[8]) + Math.abs(p[9])).toBeGreaterThan(shift ? 0.2 : -1);
      if (shift) expect(Math.abs(p[9])).toBeGreaterThan(0.2);
      let compared = 0;
      for (let x = -80; x <= 80; x += 8) {
        for (let y = -20; y <= 20; y += 8) {
          for (let z = -220; z <= 40; z += 10) {
            const oc = crown(x, y, z).applyMatrix4(camera.matrixWorldInverse);
            expect(treeOutsideView(oc, p), `${shift} ${x},${y},${z}`).toBe(shaderOutside(oc, p));
            compared++;
          }
        }
      }
      expect(compared).toBeGreaterThan(500);
    }
  });

  it('bez posunu zahodí strom za zády a nechá strom před kamerou', () => {
    const camera = viewpoint(0);
    expect(outside(camera, new THREE.Vector3(0, 0, 40))).toBe(true);
    expect(outside(camera, new THREE.Vector3(0, 0, -200))).toBe(false);
  });

  it('s posunem záběru nechá strom u spodního okraje, který souměrný test zahodil', () => {
    const camera = viewpoint(0.25);
    let visibleCount = 0, missed = 0;
    for (let x = -40; x <= 40; x += 5) {
      for (let z = -120; z <= -70; z += 5) {
        const origin = new THREE.Vector3(x, 0, z);
        if (!visible(camera, origin)) continue;
        visibleCount++;
        if (outside(camera, origin)) missed++;
      }
    }
    expect(visibleCount).toBeGreaterThan(20);
    expect(missed).toBe(0);
    expect(outside(camera, new THREE.Vector3(0, -80, -40))).toBe(true);
  });
});
