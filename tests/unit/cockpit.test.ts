import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { carBodyGeometry, splitCarGlass } from '../../src/vehicles/carGeometry';
import { BODY_SPECS, CAR_BODIES } from '../../src/vehicles/carSpecs';
import { cockpitGeometry, seatsMesh } from '../../src/vehicles/cockpit';
import { showCarGlass } from '../../src/vehicles/cockpitGlass';

describe('geometrie kabiny', () => {
  it('všechny karoserie mají konečnou výplň, strop, dveře a sedadla', () => {
    for (const body of CAR_BODIES) {
      const geometry = cockpitGeometry(BODY_SPECS[body]);
      const position = geometry.getAttribute('position');
      expect(position.count, body).toBeGreaterThan(0);
      for (let i = 0; i < position.count; i++) {
        const point = [position.getX(i), position.getY(i), position.getZ(i)];
        expect(point.every(Number.isFinite), body).toBe(true);
      }
      geometry.computeBoundingBox();
      expect(geometry.boundingBox?.isEmpty(), body).toBe(false);
    }
  });
});

it('sedadla viditelná zvenku zůstanou uvnitř karoserie', () => {
  for (const body of CAR_BODIES) {
    const spec = BODY_SPECS[body], { geometry } = seatsMesh(spec);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.max.y, body).toBeLessThan(spec.shape.roof - 0.1);
    expect(box.max.x, body).toBeLessThan(spec.width / 2);
    expect(box.min.z, body).toBeGreaterThan(-spec.length / 2);
  }
});

it('paprsky z místa řidiče potkají výplň kabiny nebo sklo', () => {
  const misses: string[] = [];
  for (const body of CAR_BODIES) {
    const spec = BODY_SPECS[body];
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const interior = new THREE.Mesh(cockpitGeometry(spec), material);
    const glass = new THREE.Mesh(splitCarGlass(carBodyGeometry(spec, 0, '#888888', false)).glass, material);
    const ray = new THREE.Raycaster(new THREE.Vector3(...spec.cockpit.camera));
    for (const direction of [[-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, -1]]) {
      ray.ray.direction.set(...direction as [number, number, number]).normalize();
      if (!ray.intersectObjects([interior, glass]).length) misses.push(`${body}: ${direction}`);
    }
    material.dispose();
  }
  expect(misses).toEqual([]);
});


it('sklo skryje jen u řízeného vozu v první osobě', () => {
  for (const body of CAR_BODIES) {
    expect(showCarGlass(true, true), body).toBe(false);
    expect(showCarGlass(true, false), body).toBe(true);
    expect(showCarGlass(false, true), body).toBe(true);
    expect(showCarGlass(false, false), body).toBe(true);
  }
});

it('podlaha kabiny svozového vozu zakryje lak karoserie pod ní', () => {
  const spec = BODY_SPECS.wasteTruck, material = new THREE.MeshBasicMaterial();
  const interior = new THREE.Mesh(cockpitGeometry(spec), material);
  const bodyMesh = new THREE.Mesh(splitCarGlass(carBodyGeometry(spec, 0, '#dc842f', false)).body, material);
  const eye = new THREE.Vector3(...spec.cockpit.camera), ray = new THREE.Raycaster();
  for (const x of [-0.5, -0.2, 0, 0.2]) for (const z of [0.35, 0.6, 0.85]) {
    ray.set(eye, new THREE.Vector3(x, -0.75, z).normalize());
    const hit = ray.intersectObjects([interior, bodyMesh])[0];
    expect(hit?.object === interior, `${x} ${z}`).toBe(true);
  }
});
