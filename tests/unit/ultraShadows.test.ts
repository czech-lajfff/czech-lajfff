import * as THREE from 'three';
import { expect, it } from 'vitest';
import { UltraShadows } from '../../src/render/UltraShadows';
import { cascades, skipCoveredShadow } from '../../src/render/nearShadow';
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

it('vzdálená mapa vynechá jen celou zakrytou dávku a při zmenšení prostřední mapy se obnoví', () => {
  const sun = new THREE.DirectionalLight(), camera = new THREE.PerspectiveCamera();
  sun.castShadow = true;
  sun.shadow.camera.right = 90;
  const shadows = new UltraShadows(new THREE.Scene(), { sun, lightDir: new THREE.Vector3(0, 0, 1) } as Sky);
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  skipCoveredShadow(mesh);
  try {
    shadows.update(camera, 0);
    const far = shadows.distant.shadow;
    shadows.distant.updateMatrixWorld();
    far.camera.updateProjectionMatrix();
    far.updateMatrices(shadows.distant);
    const frustum = far.getFrustum();
    const move = (x: number) => {
      mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(x, 0, 0));
      mesh.boundingSphere = null;
    };
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 40));
    move(40);
    mesh.computeBoundingSphere();
    // Obě instance jsou do 41 m, jejich společná koule zasahuje za bezpečnou mez 56 m.
    expect(mesh.boundingSphere!.center.length() + mesh.boundingSphere!.radius).toBeGreaterThan(56);
    expect(mesh.intersectsFrustum(frustum)).toBe(false);
    expect(mesh.intersectsFrustum(frustum.clone())).toBe(true);
    move(60); // ještě uvnitř, ale při posunu středu o 16 m už nezbývá rezerva
    expect(mesh.intersectsFrustum(frustum)).toBe(true);
    move(40);
    far.map = new THREE.WebGLRenderTarget();
    far.needsUpdate = false;
    sun.shadow.camera.right = 50;
    shadows.update(camera, 1);
    expect(far.needsUpdate).toBe(true);
    expect(mesh.intersectsFrustum(frustum)).toBe(true);
    mesh.position.x = 1000;
    mesh.updateMatrixWorld();
    expect(mesh.intersectsFrustum(frustum)).toBe(false);
  } finally {
    shadows.dispose();
    sun.dispose();
    mesh.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
