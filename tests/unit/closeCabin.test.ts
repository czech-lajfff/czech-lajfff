// Kabina Ultra z místa řidiče: ruce na věnci, náklon řidiče i blízká rovina kamery jen tam, kde se karoserie Ultra kreslí.
import { expect, it, vi } from 'vitest';
import { Vehicle, VehicleManager } from '../../src/vehicles/Vehicles';

const boat = vi.hoisted(() => ({ ready: false }));
vi.mock('../../src/vehicles/carUltra', async (load) => ({ ...await load<object>(), ultraCars: () => ({ has: () => true }), workCabs: { get: () => ({}) }, boatShells: { get: () => (boat.ready ? {} : null) } }));

const manager = (v: Vehicle, firstPerson = true): VehicleManager => Object.create(VehicleManager.prototype, {
  current: { value: v }, ctx: { value: { rig: { firstPerson } } },
});
const closeCabin = (v: Vehicle, firstPerson = true): boolean => manager(v, firstPerson).closeCabin;

it('osobní i služební vůz má z místa řidiče kabinu Ultra, zvenku ne', () => {
  for (const v of [new Vehicle('car', 0, 0, 0, '#123456', false, 'sedan'), new Vehicle('fire', 0, 0, 0, '#ffffff')]) {
    expect(closeCabin(v)).toBe(true);
    expect(closeCabin(v, false)).toBe(false);
  }
});

it('vůz s vlastním modelem bez kabiny Ultra zůstává u staré kabiny', () => {
  const truck = new Vehicle('van', 0, 0, 0, '#d98912');
  truck.externalModel = true;
  expect(closeCabin(truck)).toBe(false);
});

it('pracovní vozy dostanou z místa řidiče nákladní kabinu, zvenku ne', () => {
  const cabs = [[new Vehicle('van', 0, 0, 0, '#ffffff', false, undefined, 'salt'), 'cab-service'], [new Vehicle('van', 0, 0, 0, '#dc842f', true, 'wasteTruck'), 'cab-waste']] as const;
  for (const [v, key] of cabs) {
    expect(manager(v).workCab).toBe(key);
    expect(closeCabin(v)).toBe(true);
    expect(manager(v, false).workCab).toBeNull();
    expect(closeCabin(v, false)).toBe(false);
  }
});

it('motorový člun má pohled z očí, až když je postavená kormidelna', () => {
  const v = new Vehicle('boat', 0, 0, 0, '#1f4e79'), rig = { firstPerson: false, yaw: 0 };
  const m: VehicleManager = Object.create(VehicleManager.prototype, { current: { value: v }, ctx: { value: { rig } } });
  expect(m.toggleEyes()).toBe(false);
  expect(m.ownHands).toBe(false);
  boat.ready = true;
  expect(m.toggleEyes()).toBe(true);
  expect(rig.firstPerson).toBe(true);
  expect(m.ownHands).toBe(true);
});

it('podrobný člun skryje i sloučeného zástupce jednoduchého modelu', () => {
  const v = new Vehicle('boat', 0, 0, 0, '#1f4e79'), shown = () => v.model.root.children.filter((c) => c.visible).length;
  expect(shown()).toBe(1);
  v.setShell(true); expect(shown()).toBe(0);
  v.setDetailed(true); expect(shown()).toBe(0);
  v.setDetailed(false); v.setShell(false); expect(shown()).toBe(1);
});
