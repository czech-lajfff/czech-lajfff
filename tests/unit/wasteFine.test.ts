// Kabina svozového vozu v Ultra (#1344): nahradí jen kabinu, světla, kola a nástavba zůstávají.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { CarBatch } from '../../src/vehicles/carBatch';
import { carBodyGeometry } from '../../src/vehicles/carGeometry';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { registerWaste, wasteFineBody, wasteFineGlass } from '../../src/vehicles/ultra/wasteFine';

const SPEC = BODY_SPECS.wasteTruck, box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const lamps = (g: THREE.BufferGeometry) => { const a = g.attributes.aLamp, ids = g.index ? Array.from(g.index.array) : [...Array(a.count).keys()]; return ids.filter((i) => a.getX(i)).length; };

it('karoserie drží obrys, světla i kola a okna jsou průhledná', () => {
  const plain = carBodyGeometry(SPEC, 0, '#ffffff', true), fine = wasteFineBody(), a = box(plain), b = box(fine);
  expect((fine.attributes.position.array as Float32Array).every(Number.isFinite)).toBe(true);
  for (const [side, axis, tol] of [['min', 'y', 0.05], ['max', 'y', 0.05], ['min', 'z', 0.05], ['max', 'z', 0.1], ['min', 'x', 0.2], ['max', 'x', 0.2]] as const) expect(Math.abs(a[side][axis] - b[side][axis]), `${side} ${axis}`).toBeLessThan(tol);
  expect(lamps(fine)).toBe(lamps(plain));
  expect(fine.index!.count / 3).toBeLessThan(60_000);
  // z boku je kabinou vidět skrz okna, sloupek za nimi a střecha nikoli
  const mesh = new THREE.Mesh(fine, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
  const hits = (y: number, z: number) => { ray.set(new THREE.Vector3(3, y, z), new THREE.Vector3(-1, 0, 0)); return ray.intersectObject(mesh).length; };
  expect(hits(2.4, 2.15)).toBe(0);
  for (const [y, z] of [[2.4, 1.6], [2.9, 1.6], [2.9, 3.0], [1.5, 2.5], [2.96, 3.4]]) expect(hits(y, z), `${y} ${z}`).toBeGreaterThan(1);
  const glass = new THREE.Mesh(wasteFineGlass(), mesh.material);
  ray.set(new THREE.Vector3(3, 2.4, 2.15), new THREE.Vector3(-1, 0, 0));
  expect(ray.intersectObject(glass).length).toBe(2);
});

it('dávka ji použije jen v Ultra zblízka', () => {
  const batch = new CarBatch('zkouška', 2, true, [], ['wasteTruck']), m = new THREE.Matrix4(), white = new THREE.Color();
  const draw = (lod: 0 | 1) => { batch.begin(); expect(batch.add('wasteTruck', lod, m, white)).toBe(true); batch.end(); return batch.tris; };
  const near = draw(0), far = draw(1);
  registerWaste(batch);
  expect(draw(0)).toBe(near);
  batch.round = true;
  expect(draw(1)).toBe(far); expect(draw(0)).toBeGreaterThan(near + 25_000); expect(batch.glassMesh.visible).toBe(true);
});
