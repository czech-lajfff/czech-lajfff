import { preparedTest } from '../lib/preparedTest';
import { inStages } from '../lib/inStages';
// Odlesk displejů pro ruce řidiče: poloha ve světě patří řízenému vozu a svítí jen v noci.
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { LAMPS_OFF, UltraCars } from '../../src/vehicles/ultra/UltraCars';
import { screenWorld } from '../../src/vehicles/ultra/screenGlow';
import { packCab, packFleet, packShell } from '../../src/vehicles/ultra/shellPack';

vi.mock('../../src/vehicles/ultra/carMaterials', () => ({
  carBodyMaterial: () => new THREE.MeshStandardMaterial(), carGlassUltra: () => new THREE.MeshStandardMaterial(),
}));

preparedTest('displeje svítí na ruce jen v řízeném voze v noci a jedou s ním', 2, function* () {
  const shell = packShell('police', 'near');
  yield;
  const cars = new UltraCars(packFleet([shell])), source = cars.source();
  yield;
  const at = new THREE.Matrix4().makeRotationY(0.7).setPosition(100, 5, -40), paint = new THREE.Color();
  const draw = (lamps: object) => { cars.frame(); source.begin(); source.add('police', at, paint, 1, 1, 0, 0, undefined, { ...LAMPS_OFF, ...lamps }); source.end(); return screenWorld.value; };
  expect(draw({ head: 1 }).w).toBe(0);
  expect(draw({ own: 1, power: 1 }).w).toBe(0);
  const lit = draw({ own: 1, power: 1, head: 1 });
  expect(lit.w).toBe(3);
  const local = new THREE.Vector3(lit.x, lit.y, lit.z).applyMatrix4(at.clone().invert());
  shell.screen!.forEach((v, i) => expect(local.getComponent(i)).toBeCloseTo(v, 4));
  expect(draw({}).w).toBe(0);
});

inStages('provoz ani MHD nepřesune odlesk řízeného vozu', 2, function* () {
  const police = packShell('police', 'near');
  yield;
  const shells = [police, packShell('van', 'near')];
  yield;
  const cars = new UltraCars(packFleet(shells)), own = cars.source(), traffic = cars.source();
  yield;
  const paint = new THREE.Color(), night = { ...LAMPS_OFF, power: 1, head: 1 }, data = (cars as unknown as { data: THREE.DataTexture }).data.image;
  const centre = (id: number) => [...(data.data as Float32Array).slice((8 * data.width + id) * 4 + 2, (8 * data.width + id) * 4 + 4)];
  cars.frame(); own.begin(); traffic.begin();
  own.add('police', new THREE.Matrix4(), paint, 1, 1, 0, 0, undefined, { ...night, own: 1 });
  const hands = screenWorld.value.clone(), dash = centre(own.slots[0]);
  traffic.add('van', new THREE.Matrix4().setPosition(5, 0, 5), paint, 1, 1, 0, 0, undefined, night);
  expect(screenWorld.value.equals(hands)).toBe(true);
  expect(centre(own.slots[0])).toEqual(dash);
  [own.slots[0], traffic.slots[0]].forEach((id, i) => { const [y, z] = centre(id); expect(y).toBeCloseTo(shells[i].screen![1], 5); expect(z).toBeCloseTo(shells[i].screen![2], 5); });
  // jiná dávka bez displejů (MHD) nic nezapíše ani nesmaže
  const coach = new UltraCars(packFleet([{ ...shells[0], body: 'tram', screen: undefined }])), line = coach.source();
  coach.frame(); line.begin(); line.add('tram', new THREE.Matrix4(), paint, 1, 1, 0, 0, undefined, night);
  expect(screenWorld.value.equals(hands)).toBe(true);
}, { setupSteps: 2 });

it('kabina pracovního vozu má vlastní dávku pro jediné auto a po použití se uvolní', () => {
  const cab = new UltraCars(packFleet([packCab('cab-tow')]), 'cab-tow', false, 1), source = cab.source(), scene = new THREE.Scene(), gone = new Set<object>(), freed = (e: { target: object }): void => { gone.add(e.target); };
  scene.add(cab.group);
  for (const m of cab.group.children as THREE.BatchedMesh[]) { m.geometry.addEventListener('dispose', freed); (m.material as THREE.Material).addEventListener('dispose', freed); }
  const draw = (seated: boolean) => {
    cab.frame(); source.begin();
    const drawn = seated && source.add('cab-tow', new THREE.Matrix4(), new THREE.Color(), 0, 1, 0, 0, undefined, { ...LAMPS_OFF, own: 1, power: 1, head: 1 });
    source.end();
    return [drawn, (cab.group.children[0] as THREE.BatchedMesh).getVisibleAt(0), screenWorld.value.w];
  };
  expect(draw(true)).toEqual([true, true, 3]);
  expect(draw(true)).toEqual([true, true, 3]);
  expect(draw(false)).toEqual([false, false, 0]);
  expect(draw(true)).toEqual([true, true, 3]);
  cab.dispose();
  expect(gone.size).toBe(4);
  expect(scene.children).toHaveLength(0);
});
