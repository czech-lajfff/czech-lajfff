import { expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { Vehicle, VehicleManager } from '../../src/vehicles/Vehicles';

it('potopený služební vůz vypne sirénu', () => {
  const v = new Vehicle('fire', 0, 0, 0, '#ffffff');
  v.siren = true;
  const stopPlayerSiren = vi.fn(), player = { mode: 'drive', pos: new Vector3(), skills: { driving: 0 }, drunk: 0, setVisible() {}, spawn() {}, train() {} };
  const manager = Object.assign(Object.create(VehicleManager.prototype), {
    current: v, onExit: [], wind: new Vector3(), gravity: 9.81, surfaceGrip: 1, grip: 1, roadWet: 0, snowCover: 0, carGrip: {}, vehicles: [v],
    ctx: {
      input: { axis: () => 0, isDown: () => false, pressed: () => false, uiOpen: false, controlDevice: 'keys', bindings: {} },
      collision: { groundAt: () => ({ y: 0, water: true, level: 0 }) }, player, rig: {}, hud: { notify() {} }, audio: { stopPlayerSiren, playerSiren() {} },
    },
    vehicleBanned: () => false, roadSurfaceAt: () => 'asphalt', groundCollision: (_v: unknown, x: number, z: number) => ({ x, z, hit: false }),
    restoreWalkView() {}, removeVehicle() {}, bores: [],
  });
  manager.drive(v, 1 / 60, false);
  expect(manager.current).toBeNull();
  expect(v.siren).toBe(false);
  expect(stopPlayerSiren).toHaveBeenCalled();
});
