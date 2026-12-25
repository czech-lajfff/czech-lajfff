// Rychlý výběr instancí BatchedMesh musí dát stejný seznam jako three.js.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { geometryBounds, installBatchCulling } from '../../src/core/batchCulling';
import { Polyline } from '../../src/core/util';

type Batched = THREE.BatchedMesh & {
  _multiDrawStarts: Int32Array; _multiDrawCounts: Int32Array; _multiDrawCount: number; _multiDrawBytesPerElement: number;
  _indirectTexture: THREE.DataTexture;
  _updateDrawParameters: (c: THREE.Camera, g: THREE.BufferGeometry, m: THREE.Material) => void;
};

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function scene(): Batched {
  const mesh = new THREE.BatchedMesh(300, 6000, 12000, new THREE.MeshBasicMaterial()) as Batched;
  mesh.sortObjects = false;
  mesh.position.set(3, -2, 5); mesh.rotation.y = 0.4; mesh.updateMatrixWorld();
  const kinds = [new THREE.BoxGeometry(1, 4, 2).translate(3, 0, 0), new THREE.SphereGeometry(1.5, 8, 6), new THREE.ConeGeometry(1, 3, 7).translate(0, 9, 0)].map((g) => mesh.addGeometry(g));
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (let i = 0; i < 260; i++) {
    const id = mesh.addInstance(kinds[i % 3]);
    q.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6));
    mesh.setMatrixAt(id, m.compose(p.set(rnd() * 120 - 60, rnd() * 40 - 20, rnd() * 120 - 60), q, s.set(0.3 + rnd() * 3, 0.3 + rnd() * 3, 0.3 + rnd() * 3)));
    if (i % 11 === 0) mesh.setVisibleAt(id, false);
    if (i % 17 === 0) mesh.deleteInstance(id);
  }
  return mesh;
}
const list = (m: Batched) => ({
  starts: [...m._multiDrawStarts.subarray(0, m._multiDrawCount)], counts: [...m._multiDrawCounts.subarray(0, m._multiDrawCount)],
  ids: [...(m._indirectTexture.image.data as Uint32Array).subarray(0, m._multiDrawCount)], bpe: m._multiDrawBytesPerElement,
});

describe('installBatchCulling', () => {
  it('vybere stejné instance jako three.js, texturu nahrává jen při změně', () => {
    const original = (THREE.BatchedMesh.prototype as unknown as Batched)._updateDrawParameters;
    const mesh = scene(), cams: THREE.Camera[] = [];
    for (let i = 0; i < 40; i++) {
      const c = i % 4 === 3 ? new THREE.OrthographicCamera(-20, 20, 20, -20, 1, 90) : new THREE.PerspectiveCamera(30 + rnd() * 60, 1.6, 0.3, 40 + rnd() * 100);
      c.position.set(rnd() * 60 - 30, rnd() * 20, rnd() * 60 - 30); c.lookAt(rnd() * 60 - 30, 0, rnd() * 60 - 30);
      c.updateMatrixWorld(); cams.push(c);
    }
    const run = (c: THREE.Camera) => { mesh._updateDrawParameters(c, mesh.geometry, mesh.material as THREE.Material); return list(mesh); };
    const want = cams.map(run);
    installBatchCulling();
    expect((THREE.BatchedMesh.prototype as unknown as Batched)._updateDrawParameters).not.toBe(original);
    expect(cams.map(run)).toEqual(want);
    expect(new Set(want.map((w) => w.ids.length)).size).toBeGreaterThan(5);
    const version = mesh._indirectTexture.version;
    run(cams[39]);
    expect(mesh._indirectTexture.version).toBe(version);
    const other = cams.findIndex((_, i) => want[i].ids.join() !== want[39].ids.join() && want[i].ids.length > want[39].ids.length);
    run(cams[other]);
    expect(mesh._indirectTexture.version).toBeGreaterThan(version);
  });

  it('obaly geometrie odpovídají výpočtu three.js', () => {
    const g = new THREE.TorusKnotGeometry(3, 1, 40, 8).translate(5, 1, -2);
    const b = geometryBounds(g.attributes.position.array, g.index!.array, 0, g.index!.count);
    g.computeBoundingBox();
    expect(b.box.equals(g.boundingBox!)).toBe(true);
    const mesh = new THREE.BatchedMesh(1, 2000, 4000);
    const id = mesh.addGeometry(g), s = mesh.getBoundingSphereAt(id, new THREE.Sphere())!;
    expect(b.sphere.center.distanceTo(s.center)).toBeLessThan(1e-9);
    expect(b.sphere.radius).toBeCloseTo(s.radius, 9);
  });
});

describe('Polyline.within', () => {
  it('odpovídá vzdálenosti od sample', () => {
    const l = new Polyline([0, 0, 10, 0, 10, 20, 10, 20, -30, 45]);
    for (let i = 0; i < 400; i++) {
      const s = rnd() * 100 - 10, x = rnd() * 80 - 40, z = rnd() * 80 - 20, r = rnd() * 50, [px, pz] = l.sample(s);
      expect(l.within(s, x, z, r)).toBe(Math.hypot(px - x, pz - z) < r);
    }
  });
});
