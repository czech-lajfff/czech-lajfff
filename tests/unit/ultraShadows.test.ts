import * as THREE from 'three';
import { expect, it } from 'vitest';
import { UltraShadows } from '../../src/render/UltraShadows';
import { cascades } from '../../src/render/nearShadow';
import type { Sky } from '../../src/world/Environment';

it('odpojení uvolní jen dvě přídavné mapy a po návratu je obnoví i při stojící kameře', () => {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  sun.shadow.mapSize.set(4096, 4096);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const shadows = new UltraShadows(scene, { sun, lightDir: new THREE.Vector3(0, 1, 0) } as Sky);
  shadows.add();
  shadows.update(camera, 0);
  const near = cascades.near!, far = cascades.far!;
  const released: THREE.LightShadow[] = [];
  for (const shadow of [sun.shadow, near, far]) {
    shadow.map = new THREE.WebGLRenderTarget();
    shadow.map.addEventListener('dispose', () => released.push(shadow));
    shadow.needsUpdate = false;
  }
  shadows.remove();
  shadows.remove();
  expect(released).toEqual([near, far]);
  expect(sun.shadow.map).not.toBeNull();
  expect(near.map).toBeNull();
  expect(far.map).toBeNull();
  shadows.add();
  shadows.update(camera, 1);
  expect(near.autoUpdate).toBe(true);
  expect(far.needsUpdate).toBe(true);
  shadows.dispose();
  sun.dispose();
});
