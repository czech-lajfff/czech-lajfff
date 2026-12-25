import * as THREE from 'three';
import { expect, it } from 'vitest';
import { CABIN_MAX, dryBox, DryRoom } from '../../src/city/dryRoom';
import { BODY_SPECS, type CarBody } from '../../src/vehicles/carSpecs';
import { DRY_HELM, DRY_PLANE, dryCabin } from '../../src/vehicles/cockpit';
import { WORK_CABS } from '../../src/vehicles/ultra/workCabs';
import { HELM_SEAT } from '../../src/vehicles/ultra/boatHelm';
import { PILOT_SEAT } from '../../src/vehicles/ultra/planeCabin';
import { dryCars, RIDER_EYE, rideSeat, rideSpec, type RideKind } from '../../src/transit/rideCabin';

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** stejný výpočet jako `inCabin` v shaderech */
const inCabin = (room: DryRoom, p: THREE.Vector3): boolean => room.uniforms.uCabin.value.slice(0, room.uniforms.uCabinN.value)
  .some((m) => { const q = p.clone().applyMatrix4(m); return Math.max(Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)) < 1; });
function roomOf(world: THREE.Matrix4, boxes: readonly THREE.Matrix4[]): DryRoom {
  const room = new DryRoom();
  room.sources.push((r) => { r.begin(); for (const b of boxes) r.add(world, b); r.end(); });
  return room;
}
const world = new THREE.Matrix4().compose(v(2400, 31, -1800), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, 2.1, 0, 'YXZ')), v(1, 1, 1));
const at = (x: number, y: number, z: number): THREE.Vector3 => v(x, y, z).applyMatrix4(world);

it('zvenku se počasí nemění: bez kamery uvnitř neplatí žádný kvádr', () => {
  const room = roomOf(world, [dryBox(1.2, 0.3, 3, -5, 5)]);
  room.update(at(0, 1.6, 9)); expect(room.uniforms.uCabinN.value).toBe(0);
  room.update(at(0, 1.6, 2)); expect(room.uniforms.uCabinN.value).toBe(1);
  room.update(at(3, 1.6, 2)); expect(room.uniforms.uCabinN.value).toBe(0);
});

it('auta: u očí řidiče je sucho, nad střechou, vedle okna a před sklem dál sněží', () => {
  for (const [name, spec] of Object.entries(BODY_SPECS) as [CarBody, (typeof BODY_SPECS)[CarBody]][]) {
    const { camera, windshield: w } = spec.cockpit, room = roomOf(world, dryCabin(spec, false));
    room.update(at(...camera)); expect(room.uniforms.uCabinN.value, name).toBe(3);
    const mid = [(w.lower[1] + w.upper[1]) / 2, (w.lower[0] + w.upper[0]) / 2] as const; // čelní sklo má v CarSpec pořadí z, y
    expect(inCabin(room, at(0, mid[0], mid[1] - 0.08)), `${name} za sklem`).toBe(true);
    expect(inCabin(room, at(0, mid[0], mid[1] + 0.08)), `${name} před sklem`).toBe(false);
    expect(inCabin(room, at(0, spec.shape.roof + 0.1, camera[2])), `${name} střecha`).toBe(false);
    expect(inCabin(room, at(spec.width / 2 + 0.05, camera[1], camera[2])), `${name} bok`).toBe(false);
    // kabina s korbou: vzadu pod širým nebem sněží
    room.update(at(...camera));
    const cab = roomOf(world, dryCabin(spec, true)); cab.update(at(...camera));
    expect(inCabin(cab, at(0, camera[1], spec.cockpit.seatZ - 1)), `${name} korba`).toBe(false);
  }
});

it('pracovní vozy v Ultra: u očí řidiče odtahovky, svozu i vozu údržby je sucho, před sklem, nad střechou a za kabinou sněží', () => {
  for (const [name, { spec, lift, top }] of Object.entries(WORK_CABS)) {
    const [x, y, z] = spec.cockpit.camera, room = roomOf(world, dryCabin(spec, true)), front = spec.length / 2;
    room.update(at(x, y, z)); expect(room.uniforms.uCabinN.value, name).toBe(3);
    expect(inCabin(room, at(x, y, front - 0.2)), `${name} za sklem`).toBe(true);
    expect(inCabin(room, at(x, spec.shape.belt - 0.1, front - 0.1)), `${name} přístrojovka`).toBe(true);
    expect(inCabin(room, at(x, y, front + 0.05)), `${name} před sklem`).toBe(false);
    expect(inCabin(room, at(x, top + lift + 0.05, z)), `${name} střecha`).toBe(false);
    expect(inCabin(room, at(x, y, spec.cockpit.seatZ - 1)), `${name} za kabinou`).toBe(false);
  }
});

it('vozy MHD: sucho ve všech článcích i v měchu, za okny a před čelem sněží', () => {
  for (const kind of ['short', 'articulated', '52t', 'kt8', '15t', 'bus', 'busLong', 'trolley', 'historic', 'train', 'single'] as RideKind[]) {
    const s = rideSpec(kind), boxes = dryCars(kind), room = roomOf(world, boxes), seat = rideSeat(s), y = s.floor + RIDER_EYE;
    expect(boxes.length, kind).toBeLessThanOrEqual(CABIN_MAX);
    room.update(at(seat.x, y, seat.z)); expect(room.uniforms.uCabinN.value, kind).toBe(s.sections.length);
    for (const c of s.sections) {
      expect(inCabin(room, at(0, y, (c.z0 + c.z1) / 2)), kind).toBe(true);
      expect(inCabin(room, at(s.w / 2 + 0.05, y, c.z0)), kind).toBe(false);
      expect(inCabin(room, at(0, s.ceiling + 0.3, c.z0)), kind).toBe(false);
    }
    s.sections.slice(1).forEach((c, i) => expect(inCabin(room, at(0, y, (c.z1 + s.sections[i].z0) / 2)), `${kind} měch`).toBe(true));
    expect(inCabin(room, at(0, y, s.sections[0].z1 + 1.2)), kind).toBe(false);
  }
});

it('letadlo a kormidelna člunu: u očí je sucho, nad střechou, před sklem a na otevřené zádi sněží', () => {
  for (const [boxes, seat, roof, front, stern] of [[DRY_PLANE, PILOT_SEAT, 2.2, 1.6, -2], [DRY_HELM, HELM_SEAT, 2.25, 1.8, -1.6]] as const) {
    const room = roomOf(world, boxes), y = seat[1] + 0.75;
    room.update(at(seat[0], y, seat[2])); expect(room.uniforms.uCabinN.value).toBe(3);
    for (const [p, dry] of [[[0, y, 0], true], [[0, roof, 0], false], [[0, y, front], false], [[0, y, stern], false], [[1.2, y, 0], false]] as const)
      expect(inCabin(room, at(p[0], p[1], p[2])), p.join()).toBe(dry);
  }
});
