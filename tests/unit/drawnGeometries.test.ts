import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawnGeometries } from '../../src/render/drawnGeometries';

const mesh = (x: number, z: number) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  m.position.set(x, 0, z);
  return m;
};

describe('geometrie prvního snímku', () => {
  it('jen to, co kamera opravdu nakreslí', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    const seen = mesh(0, -10), behind = mesh(0, 10), hidden = mesh(0, -10), unseen = mesh(0, -10), layer = mesh(0, -10), always = mesh(0, 10);
    hidden.visible = false;
    (unseen.material as THREE.Material).visible = false;
    layer.layers.set(3);
    always.frustumCulled = false;
    const interleaved = mesh(0, -10);
    interleaved.geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Float32Array(9), 3), 3, 0));
    scene.add(seen, behind, hidden, unseen, layer, always, interleaved);
    expect(new Set(drawnGeometries(scene, camera))).toEqual(new Set([seen.geometry, always.geometry]));
  });
});
