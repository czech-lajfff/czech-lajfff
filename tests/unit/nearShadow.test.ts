import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { cascades, insideNear, nearShadowBatch, nearShadowOnly, singleShadow, skipParkedShadows } from '../../src/render/nearShadow';

/** podrobná mapa 40 m a mapa 90 m kolem počátku, Slunce šikmo */
function lights() {
  const make = (half: number) => {
    const l = new THREE.DirectionalLight(), c = l.shadow.camera;
    c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = 600; c.updateProjectionMatrix();
    l.position.set(120, 150, -200); l.updateMatrixWorld(); l.target.updateMatrixWorld();
    l.shadow.updateMatrices(l);
    return l;
  };
  const near = make(20), mid = make(45);
  cascades.matrix.copy(near.shadow.matrix); cascades.size = 40; cascades.mid = mid.shadow; cascades.near = near.shadow;
  return { near, mid };
}
afterEach(() => { cascades.size = 0; cascades.mid = cascades.near = cascades.far = null; });

describe('stíny jen v podrobné mapě', () => {
  it('koule je uvnitř, jen když je celá v části, kde shader nic nepřechází', () => {
    const { near } = lights(), right = new THREE.Vector3().setFromMatrixColumn(near.shadow.camera.matrixWorld, 0);
    const at = (d: number, r: number) => insideNear(right.clone().multiplyScalar(d), r);
    expect(at(0, 1)).toBe(true);
    expect(at(14.9, 1)).toBe(true);
    expect(at(15.1, 1)).toBe(false);
    expect(at(-15.1, 1)).toBe(false);
    expect(at(0, 17)).toBe(false);
    // posun po směru světla na výsledku nic nemění
    expect(insideNear(near.position.clone().multiplyScalar(0.3), 1)).toBe(true);
    cascades.size = 0;
    expect(at(0, 1)).toBe(false);
  });

  it('mesh se vynechá jen z mapy 90 m', () => {
    const { near, mid } = lights(), mesh = new THREE.Mesh(new THREE.BoxGeometry());
    nearShadowOnly(mesh);
    mesh.geometry.computeBoundingSphere(); mesh.updateMatrixWorld();
    expect(mesh.intersectsFrustum(mid.shadow.getFrustum())).toBe(false);
    expect(mesh.intersectsFrustum(near.shadow.getFrustum())).toBe(true);
    mesh.position.x = 30; mesh.updateMatrixWorld();
    expect(mesh.intersectsFrustum(mid.shadow.getFrustum())).toBe(true);
  });

  it('postava není ve vzdálené mapě a cestující ve voze ani v mapě 90 m', () => {
    const { near, mid } = lights(), far = mid.clone(), mesh = new THREE.Mesh(new THREE.BoxGeometry()), aboard = { value: false };
    far.shadow.updateMatrices(far); cascades.far = far.shadow;
    nearShadowOnly(mesh, aboard);
    mesh.geometry.computeBoundingSphere(); mesh.position.x = 30; mesh.updateMatrixWorld();
    expect(mesh.intersectsFrustum(far.shadow.getFrustum())).toBe(false);
    expect(mesh.intersectsFrustum(mid.shadow.getFrustum())).toBe(true);
    aboard.value = true;
    expect(mesh.intersectsFrustum(mid.shadow.getFrustum())).toBe(false);
    mesh.position.x = 0; mesh.updateMatrixWorld();
    expect(mesh.intersectsFrustum(near.shadow.getFrustum())).toBe(true);
  });

  it('velký předmět je vždycky jen v jedné mapě, i na okraji podrobné', () => {
    const { near, mid } = lights(), far = mid.clone(), mesh = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 3));
    far.shadow.updateMatrices(far); cascades.far = far.shadow;
    singleShadow(mesh); mesh.geometry.computeBoundingSphere();
    const right = new THREE.Vector3().setFromMatrixColumn(near.shadow.camera.matrixWorld, 0), seen = new Set<string>();
    for (let d = 0; d < 40; d += 0.5) {
      mesh.position.copy(right).multiplyScalar(d); mesh.updateMatrixWorld();
      const maps = [near, mid, far].map((l) => mesh.intersectsFrustum(l.shadow.getFrustum()));
      expect(maps.filter(Boolean)).toHaveLength(1);
      seen.add(maps.join());
    }
    expect([...seen]).toEqual(['true,false,false', 'false,true,false']);
    // bez kaskád (nižší kvalita) rozhoduje jen záběr
    cascades.size = 0; cascades.mid = cascades.near = cascades.far = null;
    expect(mesh.intersectsFrustum(mid.shadow.getFrustum())).toBe(true);
  });

  it('dávka vynechá jen pokryté instance a hned je vrátí', () => {
    const { near, mid } = lights(), mesh = new THREE.BatchedMesh(3, 24, 36), g = mesh.addGeometry(new THREE.BoxGeometry());
    const spheres = [0, 30, 1].map((x) => { mesh.setMatrixAt(mesh.addInstance(g), new THREE.Matrix4().makeTranslation(x, 0, 0)); return new THREE.Sphere(new THREE.Vector3(x, 0, 0), 1); });
    mesh.setVisibleAt(2, false);
    let seen: boolean[] = [];
    const visible = () => [0, 1, 2].map((i) => mesh.getVisibleAt(i));
    mesh.onBeforeShadow = () => { seen = visible(); };
    nearShadowBatch(mesh, spheres);
    const run = (l: THREE.DirectionalLight) => mesh.onBeforeShadow(null as never, mesh as never, null as never, l.shadow.camera, mesh.geometry, null as never, null as never);
    run(mid);
    expect(seen).toEqual([false, true, false]);
    expect(visible()).toEqual([true, true, false]);
    run(near);
    expect(seen).toEqual([true, true, false]);
  });
});

it('stín parkování vynechá jen pokryté místo a po jeho vrácení provozu ho opět kreslí', () => {
  const { mid } = lights(), far = mid.clone(), mesh = new THREE.BatchedMesh(4, 100, 300, new THREE.MeshBasicMaterial());
  far.shadow.updateMatrices(far);
  cascades.far = far.shadow;
  cascades.midCoverage.set(new THREE.Vector3(), 10);
  const g = mesh.addGeometry(new THREE.BoxGeometry()), slots = [mesh.addInstance(g), mesh.addInstance(g)];
  mesh.setMatrixAt(slots[1], new THREE.Matrix4().makeTranslation(10, 0, 0));
  mesh.addInstance(g); // provoz ve stejné oblasti
  const off = mesh.addInstance(g);
  mesh.setVisibleAt(off, false);
  slots.push(off);
  skipParkedShadows(mesh, slots);
  const count = (light: THREE.DirectionalLight) => {
    mesh.onBeforeShadow({} as THREE.WebGLRenderer, new THREE.Scene(), mid.shadow.camera, light.shadow.camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    return (mesh as unknown as { _multiDrawCount: number })._multiDrawCount;
  };
  try {
    expect(count(far)).toBe(2);
    expect(mesh.getVisibleAt(slots[0])).toBe(true);
    expect(mesh.getVisibleAt(off)).toBe(false);
    expect(count(mid)).toBe(3);
    slots.length = 0;
    expect(count(far)).toBe(3);
  } finally {
    cascades.midCoverage.makeEmpty();
    mesh.dispose();
    far.dispose();
    mid.dispose();
  }
});
