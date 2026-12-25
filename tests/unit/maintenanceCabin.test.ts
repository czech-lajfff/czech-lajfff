import { expect, it } from 'vitest';
import * as THREE from 'three';
import { MAINTENANCE_KINDS } from '../../src/activities/maintenanceLogic';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { maintenanceGeometry } from '../../src/vehicles/maintenanceModel';

const { camera, wheel, windshield } = BODY_SPECS.van.cockpit;
const eye = new THREE.Vector3(...camera);

/** kolik paprsků z očí řidiče na věnec volantu a čelním sklem ven narazí do vozu blíž než 2 m */
function blocked(geometry: THREE.BufferGeometry): number {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const targets = Array.from({ length: 12 }, (_, i) => new THREE.Vector3(
    wheel[0] + 0.19 * Math.cos(i * Math.PI / 6), wheel[1] + 0.19 * Math.sin(i * Math.PI / 6), wheel[2]));
  const [z, y] = windshield.lower;
  for (const x of [-0.8, -0.4, 0, 0.4, 0.8]) for (const up of [0.08, 0.3, 0.5]) targets.push(new THREE.Vector3(x, y + up, z));
  let n = 0;
  for (const to of targets) {
    const toWheel = to.z === wheel[2];
    ray.set(eye, to.clone().sub(eye).normalize());
    ray.far = toWheel ? eye.distanceTo(to) : 2;
    if (ray.intersectObject(mesh).length) n++;
  }
  return n;
}

it('z místa řidiče nezakrývá vůz údržby volant ani výhled čelním sklem', () => {
  for (const kind of MAINTENANCE_KINDS) {
    expect(blocked(maintenanceGeometry(kind, 0)), `${kind} zvenku`).toBeGreaterThan(0);
    expect(blocked(maintenanceGeometry(kind, 0, undefined, true)), kind).toBe(0);
  }
});

it('nástavba z místa řidiče nezasahuje do kabiny', () => {
  for (const kind of MAINTENANCE_KINDS) {
    const p = maintenanceGeometry(kind, 0, undefined, true).getAttribute('position');
    // nad podlahou, mezi zadní stěnou kabiny a čelem vozu (kola stojí v podbězích)
    for (let i = 0; i < p.count; i++) expect(p.getY(i) > 0.7 && p.getZ(i) > -0.57 && p.getZ(i) < 2.2, kind).toBe(false);
  }
});
