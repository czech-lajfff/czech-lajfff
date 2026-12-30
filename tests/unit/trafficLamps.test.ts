import { expect, it } from 'vitest';
import * as THREE from 'three';
import { TrafficRender, type CarInstance } from '../../src/roads/TrafficRender';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';

it('světla vozu nesvítí oknem dovnitř: paprsek z kabiny na ně nenarazí, zvenku jsou vidět', () => {
  const r = new TrafficRender();
  const spec = BODY_SPECS.sedan;
  const car = { x: 0, y: 0, z: 0, h: 0.7, v: 0, brake: 0, blink: 0, roll: 0, steer: 0, id: 1, izs: null, spec, color: new THREE.Color('#2a6fb0') } as unknown as CarInstance;
  r.writeCars([car], 0, 10, 1);
  const lamps = r.carLights;
  expect(lamps.count).toBe(4);
  const m = new THREE.Matrix4(), depth = new THREE.Vector3();
  for (let i = 0; i < lamps.count; i++) { lamps.getMatrixAt(i, m); expect(depth.setFromMatrixColumn(m, 2).length(), 'bok krabičky').toBeLessThan(0.01); }
  lamps.updateMatrixWorld(true);
  lamps.computeBoundingSphere();
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), car.h);
  const hits = (from: THREE.Vector3Tuple, to: THREE.Vector3Tuple) => {
    const a = new THREE.Vector3(...from).applyQuaternion(turn), b = new THREE.Vector3(...to).applyQuaternion(turn);
    return new THREE.Raycaster(a, b.sub(a).normalize()).intersectObject(lamps).length;
  };
  for (const [front, anchors] of [[1, spec.lights.head], [-1, spec.lights.tail]] as const) for (const [x, y, z] of anchors) {
    expect(hits([x, y + 0.2, z - front * 1.5], [x, y, z + front * 0.04]), 'z kabiny').toBe(0);
    expect(hits([x, y + 0.2, z + front * 1.5], [x, y, z + front * 0.04]), 'zvenku').toBeGreaterThan(0);
  }
});
