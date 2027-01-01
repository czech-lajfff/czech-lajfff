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

it('stíny schované Autem uvolní kaskády, nezaloží je znovu a po odkrytí se obnoví', () => {
  const sun = new THREE.DirectionalLight(), camera = new THREE.PerspectiveCamera();
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  const sky = { sun, lightDir: new THREE.Vector3(0, 1, 0), shadowsHidden: false };
  const scene = new THREE.Scene(), shadows = new UltraShadows(scene, sky as unknown as Sky);
  shadows.add();
  shadows.update(camera, 0);
  const near = cascades.near!, far = cascades.far!;
  let released = 0;
  for (const shadow of [near, far]) {
    shadow.map = new THREE.WebGLRenderTarget();
    shadow.map.addEventListener('dispose', () => released++);
  }
  sky.shadowsHidden = true;
  shadows.update(camera, 1);
  shadows.setSuspended(true);
  shadows.setSuspended(false);
  expect(released).toBe(2);
  expect(cascades.size).toBe(0);
  // three.js bez požadavku na překreslení mapu nezaloží; castShadow zůstává, klíč programů se nemění
  for (const shadow of [near, far]) expect([shadow.map, shadow.autoUpdate, shadow.needsUpdate]).toEqual([null, false, false]);
  for (const light of [shadows.lights[0], shadows.lights[2]]) expect((light as THREE.DirectionalLight).castShadow).toBe(true);
  sky.shadowsHidden = false;
  shadows.update(camera, 2);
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

it('pozastavení pro úvod nechá světla viditelná bez stínových průchodů a přesně vrátí stav', () => {
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.autoUpdate = false;
  sun.shadow.intensity = 0.85;
  sun.shadow.mapSize.set(4096, 4096);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const shadows = new UltraShadows(scene, { sun, lightDir: new THREE.Vector3(0, 1, 0) } as Sky);
  shadows.add();
  shadows.update(camera, 0);
  const near = cascades.near!, far = cascades.far!;
  const [nearLight, , farLight] = shadows.lights as THREE.DirectionalLight[];

  // První pozastavení před vytvořením map
  shadows.setSuspended(true);
  shadows.setSuspended(true);
  expect(shadows.isSuspended).toBe(true);
  expect(nearLight.parent).toBe(scene);
  expect(farLight.parent).toBe(scene);
  expect(nearLight.visible).toBe(true);
  expect(farLight.visible).toBe(true);
  expect(nearLight.castShadow).toBe(true);
  expect(farLight.castShadow).toBe(true);
  expect(near.autoUpdate).toBe(false);
  expect(far.autoUpdate).toBe(false);
  expect(near.needsUpdate).toBe(false);
  expect(far.needsUpdate).toBe(false);
  expect(near.intensity).toBe(0);
  expect(far.intensity).toBe(0);
  expect(cascades.size).toBe(0);
  expect(cascades.near).toBeNull();
  expect(cascades.far).toBeNull();

  // update() během pozastavení nesmí zapnout mapy ani sílu
  shadows.update(camera, 100);
  expect(near.autoUpdate).toBe(false);
  expect(far.needsUpdate).toBe(false);
  expect(near.intensity).toBe(0);
  expect(far.intensity).toBe(0);
  expect(cascades.size).toBe(0);

  // Obnovení po ukončení úvodu (mapy ještě neexistují)
  shadows.setSuspended(false);
  shadows.setSuspended(false);
  expect(shadows.isSuspended).toBe(false);
  expect(near.intensity).toBe(0.85);
  expect(far.intensity).toBe(0.85);
  expect(near.autoUpdate).toBe(true);
  expect(far.needsUpdate).toBe(true);

  // Existující mapy a far.needsUpdate = false se přesně zachovají
  near.map = new THREE.WebGLRenderTarget();
  far.map = new THREE.WebGLRenderTarget();
  near.autoUpdate = false;
  far.needsUpdate = false;
  shadows.setSuspended(true);
  expect(near.map).not.toBeNull();
  expect(far.map).not.toBeNull();
  shadows.setSuspended(false);
  expect(near.autoUpdate).toBe(false);
  expect(far.needsUpdate).toBe(false);
  expect(near.intensity).toBe(0.85);
  expect(far.intensity).toBe(0.85);

  // Odpojení (setParts fineShadows vypnuto) během pozastavení + návrat
  shadows.setSuspended(true);
  shadows.remove();
  shadows.add();
  shadows.update(camera, 200);
  expect(near.intensity).toBe(0);
  expect(far.autoUpdate).toBe(false);
  shadows.remove();
  shadows.setSuspended(false);
  expect(near.intensity).toBe(0);
  expect(near.autoUpdate).toBe(false);

  // Nízké nastavení (sun.castShadow = false)
  shadows.add();
  sun.castShadow = false;
  shadows.setSuspended(true);
  shadows.setSuspended(false);
  expect(nearLight.castShadow).toBe(false);
  expect(farLight.castShadow).toBe(false);

  shadows.dispose();
  sun.dispose();
});
