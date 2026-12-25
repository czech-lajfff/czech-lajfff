// Podrobné vozy údržby v Ultra (#1344): drží obrys jednoduchého modelu a do dávky přibydou až zblízka.
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { MAINTENANCE_KINDS } from '../../src/activities/maintenanceLogic';
import { CarBatch, paintGeometry } from '../../src/vehicles/carBatch';
import { bladeGeometry, maintenanceGeometry } from '../../src/vehicles/maintenanceModel';
import { bladeFine, maintenanceFineBody, maintenanceFineGlass, registerMaintenance } from '../../src/vehicles/ultra/maintenanceFine';

const box = (g: THREE.BufferGeometry) => { g.computeBoundingBox(); return g.boundingBox!; };
const bad = (g: THREE.BufferGeometry) => (g.attributes.position.array as Float32Array).some((v) => !Number.isFinite(v));

it.each(MAINTENANCE_KINDS)('%s drží délku, šířku, výšku i kola na zemi', (kind) => {
  const fine = maintenanceFineBody(kind), a = box(maintenanceGeometry(kind, 0)), b = box(fine);
  expect(bad(fine)).toBe(false);
  expect(b.min.y).toBeCloseTo(a.min.y, 2);
  for (const [side, axis, tol] of [['max', 'z', 0.25], ['min', 'z', 0.25], ['max', 'x', 0.2], ['min', 'x', 0.2], ['max', 'y', 0.3]] as const) expect(Math.abs(a[side][axis] - b[side][axis]), `${side} ${axis}`).toBeLessThan(tol);
  expect(fine.index!.count / 3).toBeLessThan(60_000);
  expect(bad(maintenanceFineGlass())).toBe(false);
});

it('radlice leží spodní hranou v nule a neprojde vozem', () => {
  const fine = bladeFine(), a = box(bladeGeometry(0)), b = box(fine);
  expect(bad(fine)).toBe(false);
  expect(b.min.y).toBeCloseTo(0, 5);
  expect(Math.abs(b.max.x - a.max.x)).toBeLessThan(0.15); expect(Math.abs(b.min.x - a.min.x)).toBeLessThan(0.15);
  expect(b.min.z).toBeGreaterThan(a.min.z - 0.4);
});

it('dávka mimo Ultra neroste, v Ultra dostane vůz i jeho skla', () => {
  const extras = (['plough', 'blade'] as const).flatMap((k) => ([0, 1] as const).map((lod) => [`${k}|${lod}`, paintGeometry(k === 'blade' ? bladeGeometry(lod) : maintenanceGeometry(k, lod), false)] as const));
  const batch = new CarBatch('zkouška', 4, true, extras, ['wasteTruck']), m = new THREE.Matrix4(), white = new THREE.Color();
  const draw = () => { batch.begin(); expect(batch.addCustom('plough|0', 0, m, white)).toBe(true); expect(batch.addCustom('blade|0', 0, m, white)).toBe(true); batch.end(); return batch.tris; };
  const size = () => batch.mesh.geometry.attributes.position.count, plain = draw(), before = size();
  registerMaintenance(batch);
  expect(draw()).toBe(plain); expect(size()).toBe(before); expect(batch.glassMesh.visible).toBe(false);
  batch.round = true;
  expect(draw()).toBeGreaterThan(plain + 30_000); expect(batch.glassMesh.visible).toBe(true);
  const grown = size(); draw(); expect(size()).toBe(grown);
  batch.round = false;
  expect(draw()).toBe(plain); expect(batch.glassMesh.visible).toBe(false);
});
