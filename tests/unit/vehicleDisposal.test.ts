import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Vehicle } from '../../src/vehicles/Vehicles';

it('uvolní vlastní karoserii a světlomet, ale nikoli sdílená kola či lak', () => {
  const v = new Vehicle('car', 0, 0, 0, '#ffffff');
  const body = v.model.root.getObjectByName('car-body') as THREE.Mesh;
  const lamp = v.model.lights![0];
  const bodyGeo = vi.spyOn(body.geometry, 'dispose'), lampGeo = vi.spyOn(lamp.geometry, 'dispose');
  const lampMat = vi.spyOn(lamp.material as THREE.Material, 'dispose');
  const wheel = v.model.wheels[0] as THREE.Mesh;
  const wheelGeo = vi.spyOn(wheel.geometry, 'dispose');
  const sharedPaint = vi.spyOn(wheel.material as THREE.Material, 'dispose');
  const damageMaterial = vi.spyOn(body.material as THREE.Material, 'dispose');
  v.dispose();
  for (const spy of [bodyGeo, lampGeo, lampMat, damageMaterial]) expect(spy).toHaveBeenCalledOnce();
  for (const spy of [wheelGeo, sharedPaint]) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it('obě kola bicyklu uvolní jednou, zástupce zůstane v cache', () => {
  const v = new Vehicle('ebike', 0, 0, 0, '#ffffff');
  const wheel = vi.spyOn((v.model.wheels[0] as THREE.Mesh).geometry, 'dispose');
  const proxy = vi.spyOn((v.model.root.getObjectByName('proxy') as THREE.Mesh).geometry, 'dispose');
  v.dispose();
  expect(wheel).toHaveBeenCalledOnce();
  expect(proxy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
