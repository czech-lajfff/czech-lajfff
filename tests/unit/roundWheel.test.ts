// Kulatá kola nákladních a pracovních vozů v Ultra: jen LOD0, na zemi, trojúhelníky ven, běžné kvality beze změny.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { CarBatch, paintGeometry } from '../../src/vehicles/carBatch';
import { triCount } from '../../src/vehicles/colorGeo';
import { maintenanceGeometry } from '../../src/vehicles/maintenanceModel';
import { ROUND_WHEEL, roundWheelGeo } from '../../src/vehicles/roundWheel';

for (const side of [1, -1]) for (const deep of [false, true]) it(`kolo ${side > 0 ? 'vlevo' : 'vpravo'}${deep ? ' vzadu' : ''}: kruh, vrchol dole, plochy ven`, () => {
  const g = roundWheelGeo(0.48, 0.3, side, deep).build(), p = g.attributes.position, idx = g.index!, dir = Array.from({ length: 180 }, () => 0);
  expect(triCount(g)).toBeLessThan(4500);
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 180; k++) dir[k] = Math.max(dir[k], p.getY(i) * Math.sin(k * Math.PI / 90) + p.getZ(i) * Math.cos(k * Math.PI / 90));
  expect(Math.max(...dir)).toBeLessThan(0.4801); expect(Math.min(...dir)).toBeGreaterThan(0.479);
  expect(dir[135]).toBeCloseTo(0.48, 4);
  // paprsek z boku i shora potká přivrácenou stranu, ne díru
  const mesh = new THREE.Mesh(g), ray = new THREE.Raycaster();
  for (const [o, d] of [[[side * 2, 0.1, 0.07], [-side, 0, 0]], [[side * 2, 0, 0.42], [-side, 0, 0]], [[0.01, 2, 0], [0, -1, 0]], [[-side * 2, 0.1, 0], [side, 0, 0]]] as [number[], number[]][]) {
    ray.set(new THREE.Vector3(...o as [number, number, number]), new THREE.Vector3(...d as [number, number, number]));
    const hit = ray.intersectObject(mesh)[0];
    expect(hit, `${o}`).toBeDefined(); expect(hit.distance, `${o}`).toBeLessThan(2.1);
  }
  const n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
  let wrong = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const [u, v, w] = [0, 1, 2].map((k) => idx.getX(i + k));
    a.fromBufferAttribute(p, u); b.fromBufferAttribute(p, v).sub(a); c.fromBufferAttribute(p, w).sub(a); b.cross(c);
    if (b.length() < 1e-9) continue;
    m.fromBufferAttribute(n, u).add(c.fromBufferAttribute(n, v)).add(c.fromBufferAttribute(n, w));
    if (m.dot(b) < 0) wrong++;
  }
  expect(wrong).toBe(0);
});

it('dávka naroste až s kulatými koly a jen v LOD0', () => {
  const raw = maintenanceGeometry('sweep', 0), extra = paintGeometry(raw, false), batch = new CarBatch('zkouška', 2, true, [['sweep|0', extra], ['sweep|1', extra]], ['wasteTruck']);
  batch.roundShapes.set('sweep|0', () => paintGeometry(maintenanceGeometry('sweep', 0, ROUND_WHEEL), false));
  const m = new THREE.Matrix4(), white = new THREE.Color(), draw = (lod: 0 | 1) => {
    batch.begin();
    expect(batch.add('wasteTruck', lod, m, white)).toBe(true); expect(batch.addCustom(`sweep|${lod}`, lod, m, white)).toBe(true);
    batch.end();
    return batch.tris;
  };
  const vertices = () => batch.mesh.geometry.attributes.position.count, near = draw(0), far = draw(1), size = vertices();
  expect(size).toBe(vertices());
  batch.round = true;
  expect(draw(1)).toBe(far); expect(vertices()).toBe(size);
  const round = draw(0), grown = vertices();
  expect(round).toBeGreaterThan(near + 10_000); expect(round).toBeLessThan(near + 45_000);
  expect(batch.bodyAt(0)).toEqual({ body: 'wasteTruck', lod: 0 });
  expect(draw(0)).toBe(round); expect(vertices()).toBe(grown);
  expect(batch.glassMesh.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]); // i po zvětšení dávky
  batch.round = false;
  expect(draw(0)).toBe(near);
});
