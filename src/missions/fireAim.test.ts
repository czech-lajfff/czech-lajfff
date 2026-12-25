import { expect, it, vi } from 'vitest';
import { FireCall } from './FireCall';
import type { GameCtx } from '../core/ctx';
import type { Fires } from '../effects/fire';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { aimFacadeWindow, aimVessel, sprayRange } from './fireAim';
import type { FacadeFirePlan } from '../world/facade';

const facade: FacadeFirePlan = {
  buildingId: 1,
  base: 0,
  anchor: { x: 0, y: 6, z: 0 },
  approach: { x: 0, z: 5 },
  normal: { x: 0, z: 1 },
  tangent: { x: 1, z: 0 },
  windows: [{ x: 0, y: 6, z: 0 }],
  halfWidth: 0.54,
  halfHeight: 0.92,
};

it('omezuje dosah a skloněním proudnice zkrátí proud', () => {
  expect(sprayRange(-0.9)).toBe(20);
  expect(sprayRange(0)).toBe(20);
  expect(sprayRange(1.35)).toBe(1);
  expect(sprayRange(Math.atan(1.05 / 7))).toBeCloseTo(7);
});

it('míří do roviny domu a započítá zásah pouze uvnitř hořícího okna', () => {
  const center = aimFacadeWindow({ x: 0, y: 6, z: 5 }, Math.PI, 0, facade);
  expect(center?.hit).toBe(true);
  expect(center?.point.x).toBeCloseTo(0);
  expect(center?.point.y).toBeCloseTo(6);
  expect(center?.point.z).toBeCloseTo(0);
  expect(aimFacadeWindow({ x: 2, y: 6, z: 5 }, Math.PI, 0, facade)?.hit).toBe(false);
  expect(aimFacadeWindow({ x: 0, y: 4, z: 5 }, Math.PI, -Math.atan2(2, 5), facade)?.hit).toBe(true);
  expect(aimFacadeWindow({ x: 0, y: 6, z: 5 }, 0, 0, facade)).toBeNull();
  expect(aimFacadeWindow({ x: 0, y: 6, z: 30 }, Math.PI, 0, facade, 24)).toBeNull();
});

it('při začátku oslav uklidí obsazenou cisternu až po bezpečném vystoupení', () => {
  const truck = { speed: 2 } as Vehicle;
  const onExit: ((v: Vehicle) => void)[] = [];
  const vehicles = { current: truck as Vehicle | null, onExit, onImpact: [], tryExit: vi.fn(), removeVehicle: vi.fn() };
  const ctx = {
    time: { today: { y: 2026, m: 12, d: 31 }, hours: 22 },
    hud: { notify: vi.fn() },
    collision: { removeTile: vi.fn() },
    audio: { stopWaterHiss: vi.fn() }, player: { avatar: { setDuty: vi.fn() } },
  } as unknown as GameCtx;
  const fires = { stop: vi.fn(), setWork: vi.fn() };
  const street = { close: vi.fn(() => true), reopen: vi.fn(), parkedNear: () => [] };
  const call = new FireCall(ctx, vehicles as unknown as VehicleManager, fires as unknown as Fires,
    { setMissionPoint: vi.fn() }, { refuseSecond: () => false, record: vi.fn() }, () => null, street);
  Object.assign(call, { truck, site: { x: 0, z: 0 }, closedEdge: 7 });
  call.update();
  call.update();
  expect(fires.stop).toHaveBeenCalledOnce();
  expect(street.reopen).toHaveBeenCalledOnce();
  expect(street.reopen).toHaveBeenCalledWith(7);
  expect(vehicles.tryExit).toHaveBeenCalledOnce();
  expect(vehicles.removeVehicle).not.toHaveBeenCalled();
  vehicles.current = null;
  for (const exit of onExit) exit(truck);
  expect(vehicles.removeVehicle).toHaveBeenCalledWith(truck);
  for (const exit of onExit) exit(truck);
  expect(vehicles.removeVehicle).toHaveBeenCalledOnce();
});

it.each([['odjezd', 'drive', 60, 0], ['odpojení při hašení', 'spray', 0, 60]] as const)('%s s nedoplněnou nádrží zruší cestu k hydrantu', (_, stage, truckX, playerX) => {
  const setMissionPoint = vi.fn();
  const ctx = {
    outdoors: true, player: { mode: 'foot', pos: { x: playerX, z: 0 } }, input: { uiOpen: false, isDown: () => false },
    rig: {}, hud: { notify: vi.fn() }, terrain: { heightAt: () => 0 }, offerInteraction: vi.fn(), scene: { add: vi.fn() },
  } as unknown as GameCtx;
  const vehicles = { current: null, onExit: [], onImpact: [] };
  const call = new FireCall(ctx, vehicles as unknown as VehicleManager, { intensity: 1 } as unknown as Fires,
    { setMissionPoint }, { refuseSecond: () => false, record: vi.fn() }, () => null, { close: () => true, reopen: vi.fn(), parkedNear: () => [] });
  const inner = call as unknown as { stopRefill(): void; updateWaterSupply(dt: number): void; refilling: boolean };
  Object.assign(call, { truck: { pos: { x: truckX, y: 0, z: 0 }, heading: 0 }, site: { x: 200, z: 0, street: 'Zkušební' }, stage,
    hydrant: {}, hydrantSpot: { x: 0, z: 0, pillar: true }, refilling: true, waterL: 900 });
  if (stage === 'drive') inner.updateWaterSupply(0.1);
  else inner.stopRefill();
  expect(inner.refilling).toBe(false);
  const point = setMissionPoint.mock.lastCall![1];
  if (stage === 'drive') expect(point).toMatchObject({ x: 200, z: 0 });
  else expect(point).toBeNull();
  // S prázdnou nádrží trasa k hydrantu zůstane.
  setMissionPoint.mockClear();
  Object.assign(call, { refilling: true, waterL: 0 });
  inner.stopRefill();
  expect(setMissionPoint).not.toHaveBeenCalled();
});

it('proud do hořícího kontejneru končí v otvoru, vedle a nad plameny ho mine', () => {
  const from = { x: 0, y: 1.1, z: 0 }, bin = { x: 0, z: 5, base: 0, mouth: 0.9 };
  const ground = Math.atan(1.1 / 5), hit = aimVessel(from, 0, ground, bin)!;
  expect(hit.z).toBeCloseTo(5);
  expect(hit.y).toBeCloseTo(0.78);
  expect(aimVessel(from, 0, -0.05, bin)!.y).toBeCloseTo(1.02);
  expect(aimVessel(from, 0, -0.3, bin)).toBeNull();
  expect(aimVessel(from, 0, 0.6, bin)).toBeNull();
  expect(aimVessel(from, 0.3, ground, bin)).toBeNull();
  expect(aimVessel(from, Math.PI, ground, bin)).toBeNull();
  // Zásah kraje se drží uvnitř nádoby na straně, kam hráč míří.
  expect(aimVessel(from, 0.12, ground, bin)!.x).toBeGreaterThan(0.2);
});
