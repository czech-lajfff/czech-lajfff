import { Euler, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { getLanguage, setLanguage, t } from '../../src/i18n';
import { VehicleManager } from '../../src/vehicles/Vehicles';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';

it('vůz bez hráče v běžné dávce brzdí a couvá i ve dne, výstražná světla má jen při stání', () => {
  const updateLamps = vi.fn(), light = { visible: false };
  const car = {
    carSpec: BODY_SPECS.fire, pos: new Vector3(), model: { root: new Group(), lights: [light], updateLamps },
    heading: 0, pitch: 0, lean: 0, rollAlong() {}, speed: 3, braking: true, engineOn: true,
    damage: { hazards: false, brokenMask: 2 },
  };
  const manager = Object.assign(Object.create(VehicleManager.prototype), {
    vehicles: [car], ctx: { camera: { position: new Vector3() }, rig: {} }, near: [0], lamps: {},
    tmpPos: new Vector3(), tmpQ: new Quaternion(), tmpE: new Euler(), tmpM: new Matrix4(), tmpS: new Vector3(1, 1, 1),
    parkedCars: { begin() {}, add: () => true, end() {} }, dark: () => 0,
    bodyOrigin() {}, lean() {}, drawWorkCab() {}, drawBoats() {}, drawPlanes() {}, openTender() {},
  });
  manager.writeParked();
  expect(light.visible).toBe(true);
  expect(updateLamps).toHaveBeenLastCalledWith(false, true, 0, false, false, 2);
  car.braking = false;
  car.damage.hazards = true;
  car.speed = -0.5;
  manager.writeParked();
  expect(updateLamps).toHaveBeenLastCalledWith(false, false, 0, true, false, 2);
  car.speed = -0.05;
  manager.writeParked();
  expect(updateLamps).toHaveBeenLastCalledWith(false, false, 0, false, true, 2);
  car.speed = 0;
  car.engineOn = false;
  car.braking = true;
  manager.writeParked();
  expect(light.visible).toBe(false);
  expect(updateLamps).toHaveBeenCalledTimes(3);
});

it('každá dotyková rada v letadle použije jazyk při zobrazení', () => {
  const notify = vi.fn(), previous = getLanguage();
  const manager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx: { hud: { notify }, input: { touchMode: true }, gameMode: 'sports' }, current: { kind: 'plane' },
  });
  try {
    setLanguage('cs');
    manager.planeHelp();
    expect(notify.mock.calls[0][0]).toBe(t('veh.planeHelp'));
    setLanguage('en');
    manager.nextPlaneTip(60);
    manager.nextPlaneTip(60);
    expect(notify.mock.calls[1][0]).toBe(t('veh.planeSteer'));
    expect(notify.mock.calls[2][0]).toBe(t('skydive.planeHint', { exit: 'F' }));
  } finally { setLanguage(previous); }
});
