import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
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

it('sdílený stínový materiál zkompiluje pro každou stranu zvlášť, domy i s výchozím materiálem', async () => {
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const scene = new THREE.Scene();
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ side }));
    mesh.castShadow = true;
    mesh.customDepthMaterial = shadowDepth.mesh;
    scene.add(mesh);
  }
  const house = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  house.castShadow = house.userData.defaultDepth = true;
  scene.add(house);
  // strana se čte ve chvíli volání compile, stejně jako v three.js
  const seen: [boolean, number][] = [];
  const renderer = {
    getRenderTarget: () => null,
    setRenderTarget() {},
    compileAsync(root: THREE.Object3D) {
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshDepthMaterial | undefined;
        if (m) seen.push([m === shadowDepth.mesh, m.depthPacking === THREE.BasicDepthPacking ? -1 : m.side]);
      });
      return Promise.resolve();
    },
  } as unknown as THREE.WebGLRenderer;

  await warmupDepthPrograms(renderer, scene, new THREE.Camera());
  expect(seen.sort()).toEqual([[false, -1], [true, THREE.BackSide], [true, THREE.DoubleSide]].sort());
  geometry.dispose();
});

it('čeká na každou variantu sdíleného materiálu, i když compileAsync hlídá jen poslední', async () => {
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const scene = new THREE.Scene();
  for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ side }));
    mesh.castShadow = true;
    mesh.customDepthMaterial = shadowDepth.mesh;
    scene.add(mesh);
  }
  const programs: { ready: boolean; isReady(): boolean }[] = [];
  const renderer = {
    info: { programs },
    getRenderTarget: () => null,
    setRenderTarget() {},
    compileAsync() {
      programs.push({ ready: false, isReady() { return this.ready; } });
      return Promise.resolve(); // poslední program sdíleného materiálu už je hotový
    },
  } as unknown as THREE.WebGLRenderer;

  let finished = false;
  const done = warmupDepthPrograms(renderer, scene, new THREE.Camera()).then(() => { finished = true; });
  expect(programs).toHaveLength(2);
  const tick = () => new Promise((r) => setTimeout(r, 30));
  programs[1].ready = true;
  await tick();
  expect(finished).toBe(false);
  programs[0].ready = true;
  await done;
  expect(finished).toBe(true);
  geometry.dispose();
});

it.each(['lhůta', 'ztráta kontextu'])('compileAsync, které se nikdy nesplní, čekání neprodlouží: %s', async (reason) => {
  vi.useFakeTimers();
  try {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
    mesh.castShadow = true;
    mesh.customDepthMaterial = shadowDepth.mesh;
    scene.add(mesh);
    let lost = false;
    const renderer = {
      info: { programs: [] },
      getContext: () => ({ isContextLost: () => lost }),
      getRenderTarget: () => null,
      setRenderTarget() {},
      compileAsync: () => new Promise(() => {}),
    } as unknown as THREE.WebGLRenderer;

    let finished = false;
    void warmupDepthPrograms(renderer, scene, new THREE.Camera()).then(() => { finished = true; });
    await vi.advanceTimersByTimeAsync(1000);
    expect(finished).toBe(false);
    if (reason === 'lhůta') await vi.advanceTimersByTimeAsync(30_000);
    else { lost = true; await vi.advanceTimersByTimeAsync(100); }
    expect(finished).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    geometry.dispose();
  } finally {
    vi.useRealTimers();
  }
});
