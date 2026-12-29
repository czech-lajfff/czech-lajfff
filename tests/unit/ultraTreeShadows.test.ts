import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { cascades } from '../../src/render/nearShadow';
import { coarseShadows } from '../../src/world/ultra/green/coarseShadows';

describe('hrubší stíny stromů', () => {
  const setup = () => {
    const mesh = new THREE.BatchedMesh(4, 100, 300, new THREE.MeshBasicMaterial()), pairs: number[] = [];
    mesh.sortObjects = false;
    const distant: number[] = [];
    coarseShadows(mesh, pairs, distant);
    const fine = mesh.addGeometry(new THREE.SphereGeometry(1, 8, 6)), coarse = mesh.addGeometry(new THREE.BoxGeometry());
    const last = mesh.addGeometry(new THREE.PlaneGeometry());
    pairs.push(fine, coarse);
    distant.push(fine, last, coarse, last);
    mesh.addInstance(fine);
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 20);
    camera.position.z = 10;
    camera.updateMatrixWorld();
    const drawn = () => (mesh as unknown as { _multiDrawCounts: Int32Array })._multiDrawCounts[0];
    const shadow = (light = camera) => mesh.onBeforeShadow({} as THREE.WebGLRenderer, new THREE.Scene(), camera, light, mesh.geometry, mesh.material as THREE.Material, null as never);
    const main = () => mesh.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    return { mesh, fine, coarse, drawn, shadow, main };
  };

  it('stín kreslí hrubší geometrii, hlavní průchod dál podrobnou', () => {
    const { mesh, fine, drawn, shadow, main } = setup();
    shadow();
    expect(drawn()).toBe(36);
    expect(mesh.getGeometryIdAt(0)).toBe(fine);
    main();
    expect(drawn()).toBe(mesh.getGeometryRangeAt(fine)!.count);
    expect(drawn()).toBeGreaterThan(36);
  });

  it('jen vzdálená mapa zjednoduší obě bližší úrovně na poslední', () => {
    const { mesh, fine, coarse, drawn, shadow, main } = setup();
    const previous = cascades.far;
    try {
      cascades.far = new THREE.DirectionalLight().shadow;
      const light = cascades.far.camera;
      light.position.z = 10;
      light.updateMatrixWorld();
      for (const id of [fine, coarse]) {
        mesh.setGeometryIdAt(0, id);
        shadow(light);
        expect(drawn()).toBe(6);
        shadow();
        expect(drawn()).toBe(36);
        main();
        expect(drawn()).toBe(mesh.getGeometryRangeAt(id)!.count);
      }
    } finally { cascades.far = previous; }
  });
});
