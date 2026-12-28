import { expect, it } from 'vitest';
import * as THREE from 'three';
import { BLOCK_STRIDE, FAR_STRIDE } from '../../src/world/farWoods';
import { FarTrees } from '../../src/world/trees';

// šest bloků po jedné koruně kolem kamery
const woods = () => {
  const trees = new Float32Array(6 * FAR_STRIDE), blocks = new Int32Array(6 * BLOCK_STRIDE);
  for (let i = 0; i < 6; i++) {
    trees.set([100 + i * 250, 10, -100, 0, 0, 10], i * FAR_STRIDE);
    blocks.set([i, -1, i, 1, 1], i * BLOCK_STRIDE);
  }
  return { trees, blocks };
};

const looked = (msPerClockRead: number): number => {
  let now = 0, calls = 0;
  const far = new FarTrees(500, () => (now += msPerClockRead));
  far.set(woods());
  const cam = new THREE.PerspectiveCamera(62, 1.6, 0.3, 5000);
  cam.updateMatrixWorld();
  far.update(cam, () => false, true, () => { calls++; return true; });
  return calls;
};

it('ověří všechny bloky, když na ně čas stačí, a po vyčerpání stropu aspoň jeden', () => {
  expect(looked(0)).toBe(6);
  expect(looked(5)).toBeLessThanOrEqual(2);
});

it.each([true, false])('po vyčerpání stropu se při pohybu vystřídají všechny bloky (mimo záběr %s)', (real) => {
  let now = 0;
  const far = new FarTrees(500, () => (now += 5)), f = woods(), seen = new Set<number>();
  far.set(f);
  const cam = new THREE.PerspectiveCamera(62, 1.6, 0.3, 5000);
  for (let i = 0; i < 12; i++) {
    cam.position.x += 7;
    cam.updateMatrixWorld();
    // se skutečnými stromy je ověřuje jen kruh, bez nich i průchod záběru
    far.update(cam, () => real, true, (x) => { seen.add(Math.round((x - 100) / 250)); return true; });
  }
  expect(seen.size).toBe(6);
});
