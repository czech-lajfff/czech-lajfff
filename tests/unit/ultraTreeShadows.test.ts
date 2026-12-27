import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { coarseShadows } from '../../src/world/ultra/green/coarseShadows';

describe('hrubší stíny stromů', () => {
  const setup = () => {
    const mesh = new THREE.BatchedMesh(4, 100, 300, new THREE.MeshBasicMaterial()), pairs: number[] = [];
    mesh.sortObjects = false;
    coarseShadows(mesh, pairs);
    const fine = mesh.addGeometry(new THREE.SphereGeometry(1, 8, 6)), coarse = mesh.addGeometry(new THREE.BoxGeometry());
    pairs.push(fine, coarse);
    mesh.addInstance(fine);
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 20);
    camera.position.z = 10;
    camera.updateMatrixWorld();
    const drawn = () => (mesh as unknown as { _multiDrawCounts: Int32Array })._multiDrawCounts[0];
    const shadow = () => mesh.onBeforeShadow({} as THREE.WebGLRenderer, new THREE.Scene(), camera, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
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
});
