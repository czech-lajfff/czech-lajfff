import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { buildAnezskyConvent } from '../../src/interiors/anezskyConvent';
import { disposeInteriorScene } from '../../src/interiors/disposeScene';
import { buildMallModel } from '../../src/interiors/mallModel';

/** Minimální 2D kontext pro canvasovou texturu atlasů v Node testu. */
function fakeCanvas() {
  const gradient = { addColorStop() {} };
  const context = new Proxy({} as Record<PropertyKey, unknown>, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'measureText') return () => ({ width: 0 });
      return () => {};
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  return { width: 0, height: 0, getContext: (_kind: string) => context };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('úklid interiérové scény', () => {
  it('uvolní nesdílené geometrie a materiály a sdílené zdroje ponechá', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const sharedGeometry = new THREE.BoxGeometry(1, 1, 1);
    const sharedMaterial = new THREE.MeshBasicMaterial();
    sharedGeometry.userData.shared = true;
    sharedMaterial.userData.shared = true;
    scene.add(new THREE.Mesh(geometry, material), new THREE.Mesh(sharedGeometry, sharedMaterial));

    const disposeGeometry = vi.spyOn(geometry, 'dispose');
    const disposeMaterial = vi.spyOn(material, 'dispose');
    const keepGeometry = vi.spyOn(sharedGeometry, 'dispose');
    const keepMaterial = vi.spyOn(sharedMaterial, 'dispose');
    disposeInteriorScene(scene);

    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    expect(keepGeometry).not.toHaveBeenCalled();
    expect(keepMaterial).not.toHaveBeenCalled();
  });

  it('uvolní i materiály v poli a instancované dávky', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const first = new THREE.MeshBasicMaterial();
    const second = new THREE.MeshBasicMaterial();
    scene.add(new THREE.Mesh(geometry, [first, second]));
    const instancedMaterial = new THREE.MeshBasicMaterial();
    const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), instancedMaterial, 1);
    const disposeInstanced = vi.spyOn(instanced, 'dispose');
    const disposeInstancedMaterial = vi.spyOn(instancedMaterial, 'dispose');
    scene.add(instanced);

    const firstDispose = vi.spyOn(first, 'dispose');
    const secondDispose = vi.spyOn(second, 'dispose');
    disposeInteriorScene(scene);

    expect(firstDispose).toHaveBeenCalledOnce();
    expect(secondDispose).toHaveBeenCalledOnce();
    expect(disposeInstanced).toHaveBeenCalledOnce();
    expect(disposeInstancedMaterial).toHaveBeenCalledOnce();
  });

  it('uvolní i čáry a body a sdílený materiál ponechá', () => {
    const scene = new THREE.Scene();
    const lineGeometry = new THREE.BufferGeometry();
    const lineMaterial = new THREE.LineBasicMaterial();
    scene.add(new THREE.LineSegments(lineGeometry, lineMaterial));
    const keepMaterial = new THREE.LineBasicMaterial();
    keepMaterial.userData.shared = true;
    scene.add(new THREE.Points(new THREE.BufferGeometry(), keepMaterial));
    const disposeGeometry = vi.spyOn(lineGeometry, 'dispose');
    const disposeMaterial = vi.spyOn(lineMaterial, 'dispose');
    const keep = vi.spyOn(keepMaterial, 'dispose');

    disposeInteriorScene(scene);

    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect(disposeMaterial).toHaveBeenCalledOnce();
    expect(keep).not.toHaveBeenCalled();
  });

  it('instancovaný mesh s vlastním úklidem (userData.shared) nechá být, jeho geometrii uvolní', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    material.userData.shared = true;
    const instanced = new THREE.InstancedMesh(geometry, material, 1);
    instanced.userData.shared = true;
    scene.add(instanced);
    const disposeInstanced = vi.spyOn(instanced, 'dispose');
    const disposeGeometry = vi.spyOn(geometry, 'dispose');

    disposeInteriorScene(scene);

    expect(disposeInstanced).not.toHaveBeenCalled();
    expect(disposeGeometry).toHaveBeenCalledOnce();
  });

  it('Anežský klášter: dva průchody uvolní každý vlastní materiál, atlas i geometrii právě jednou', async () => {
    vi.stubGlobal('document', { hidden: false, createElement: () => fakeCanvas() });
    const builder = buildAnezskyConvent({ hud: { notify: vi.fn() } } as unknown as GameCtx);
    for (let visit = 1; visit <= 2; visit++) {
      const built = await builder('', async () => {});
      const paintings = built.scene.getObjectByName('anezsky:canvas-paintings') as THREE.Mesh;
      const glass = built.scene.getObjectByName('anezsky:cloister-and-vitrine-glass') as THREE.Mesh;
      expect(paintings).toBeDefined();
      expect(glass).toBeDefined();
      const paintingMaterial = paintings.material as THREE.MeshStandardMaterial;
      const windowMaterial = glass.material as THREE.MeshBasicMaterial;
      const atlas = paintingMaterial.map!;
      const spies = {
        atlas: vi.spyOn(atlas, 'dispose'),
        painting: vi.spyOn(paintingMaterial, 'dispose'),
        window: vi.spyOn(windowMaterial, 'dispose'),
        paintingGeometry: vi.spyOn(paintings.geometry, 'dispose'),
        windowGeometry: vi.spyOn(glass.geometry, 'dispose'),
      };
      built.dispose?.();
      disposeInteriorScene(built.scene);
      for (const [name, spy] of Object.entries(spies)) {
        expect(spy, `${name} (${visit}. návštěva)`).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('obchodní centrum: dva průchody uvolní atlas nápisů a eskalátor každý právě jednou', () => {
    vi.stubGlobal('document', { hidden: false, createElement: () => fakeCanvas() });
    for (let visit = 1; visit <= 2; visit++) {
      const model = buildMallModel();
      const labelMeshes: THREE.Mesh[] = [];
      const stepMeshes: THREE.InstancedMesh[] = [];
      model.scene.traverse(object => {
        if (object instanceof THREE.InstancedMesh) stepMeshes.push(object);
        const mesh = object as THREE.Mesh;
        const material = mesh.isMesh ? mesh.material : null;
        const map = material && !Array.isArray(material) ? (material as THREE.MeshBasicMaterial).map as (THREE.Texture & { isCanvasTexture?: boolean }) | null : null;
        if (map?.isCanvasTexture) labelMeshes.push(mesh);
      });
      expect(labelMeshes).toHaveLength(1);
      expect(stepMeshes).toHaveLength(1);
      const labelMesh = labelMeshes[0]!;
      const steps = stepMeshes[0]!;
      const material = labelMesh.material as THREE.MeshBasicMaterial;
      const atlas = material.map!;
      const spies = {
        atlas: vi.spyOn(atlas, 'dispose'),
        labelMaterial: vi.spyOn(material, 'dispose'),
        labelGeometry: vi.spyOn(labelMesh.geometry, 'dispose'),
        steps: vi.spyOn(steps, 'dispose'),
        stepsGeometry: vi.spyOn(steps.geometry, 'dispose'),
      };
      model.dispose();
      disposeInteriorScene(model.scene);
      for (const [name, spy] of Object.entries(spies)) {
        expect(spy, `${name} (${visit}. návštěva)`).toHaveBeenCalledTimes(1);
      }
    }
  });
});
