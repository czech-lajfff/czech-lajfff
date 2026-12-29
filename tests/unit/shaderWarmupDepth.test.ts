import * as THREE from 'three';
import { expect, it } from 'vitest';
import { SkyBirds } from '../../src/city/skyBirds';
import type { GameCtx } from '../../src/core/ctx';
import { warmupDepthPrograms } from '../../src/core/shaderWarmup';
import { shadowDepth } from '../../src/world/colorBatch';

it('předkompiluje stínový program SkinnedMesh se stejným depth materiálem a kostrou', async () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint8BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const material = new THREE.MeshStandardMaterial();
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  mesh.customDepthMaterial = shadowDepth.skinned;
  mesh.bind(new THREE.Skeleton([new THREE.Bone()]));
  // Při předkompilaci už může postava stát v jiné póze než při navázání kostry.
  const inverse = mesh.skeleton.boneInverses[0].clone();
  mesh.skeleton.bones[0].matrixWorld.makeTranslation(1, 2, 3);
  const scene = new THREE.Scene();
  scene.add(mesh);

  const seen: THREE.SkinnedMesh[] = [];
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    compileAsync(root: THREE.Object3D) {
      root.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) seen.push(o as THREE.SkinnedMesh);
      });
      return Promise.resolve();
    },
  } as unknown as THREE.WebGLRenderer;

  await warmupDepthPrograms(renderer, scene, new THREE.Camera());
  expect(seen).toHaveLength(1);
  expect(mesh.skeleton.boneInverses[0]).toEqual(inverse);
  expect(seen[0].material).toBe(shadowDepth.skinned);
  expect(seen[0].skeleton).toBe(mesh.skeleton);
  expect(seen[0].geometry).toBe(geometry);
  geometry.dispose();
  material.dispose();
});

it('prázdná dávka ptáků má barvy instancí už před prvním letem', () => {
  const { mesh } = new SkyBirds({ scene: new THREE.Scene() } as GameCtx);
  expect(mesh.count).toBe(0);
  expect(mesh.instanceColor?.count).toBe(mesh.instanceMatrix.count);
  mesh.dispose();
  mesh.geometry.dispose();
  if (!Array.isArray(mesh.material)) mesh.material.dispose();
});
