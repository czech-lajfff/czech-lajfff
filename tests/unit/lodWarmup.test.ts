import * as THREE from 'three';
import { expect, it } from 'vitest';
import { lodWarmupMaterials } from '../../src/core/lodWarmup';
import { warmupPrograms } from '../../src/core/shaderWarmup';
import type { WorldManifest } from '../../src/data/types';
import { Buildings } from '../../src/world/Buildings';
import { buildLodGeometry } from '../../src/world/buildingGeometry';

it('připraví právě používané dvojice materiálu a barvy bloků a zachová prolnutí LOD0', async () => {
  const buildings = new Buildings({ tileSize: 500 } as WorldManifest);
  const scene = new THREE.Scene();
  const proxies: THREE.Mesh[] = [];
  const renderer = {
    info: {},
    compileAsync() {
      scene.traverse(o => { if (o instanceof THREE.Mesh) proxies.push(o); });
      return Promise.resolve();
    },
  } as unknown as THREE.WebGLRenderer;
  await warmupPrograms(renderer, scene, new THREE.Camera(), lodWarmupMaterials(buildings));

  // Porovnat až skutečné zástupce z warmupPrograms s dávkami postavenými po loadFar.
  const b = { id: 1, h: 12, p: Float32Array.of(0, 0, 10, 0, 10, 8, 0, 8) };
  const g = buildLodGeometry([{ b, base: 0, tx: 0, tz: 0 }])!;
  const capacity = { vertices: g.position.length / 3, indices: g.index.length };
  buildings.initLod(1, [capacity, capacity, capacity]);
  buildings.addLodTile(0, 0, g, [g, g]);
  const [lod1, lod2, lod3] = buildings.lodGroup.children as THREE.BatchedMesh[];
  const channels = (mesh: THREE.Mesh) => mesh.geometry.getAttribute('color').itemSize;
  expect([lod1, lod2, lod3].map(channels)).toEqual([4, 3, 3]);

  const blocks = proxies.filter(m => m instanceof THREE.BatchedMesh);
  expect(blocks).toHaveLength(3);
  for (const [mesh, material] of [[lod2, lod2.material], [lod1, lod1.material], [lod1, buildings.fadingLodMaterial]] as const) {
    const proxy = blocks.find(m => m.material === material && channels(m) === channels(mesh))!;
    expect(proxy.receiveShadow).toBe(mesh.receiveShadow);
    if (mesh === lod1) {
      for (const [name, attr] of Object.entries(mesh.geometry.attributes)) {
        expect(proxy.geometry.getAttribute(name)).toMatchObject({ itemSize: attr.itemSize, normalized: attr.normalized });
      }
    }
  }
  expect(proxies).toHaveLength(4);
  expect(proxies.some(m => m.type === 'Mesh' && m.material === buildings.fadingMaterial && m.receiveShadow)).toBe(true);
});
