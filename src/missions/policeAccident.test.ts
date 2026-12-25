import { Scene } from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { Vehicle } from '../vehicles/Vehicles';
import { PoliceAccident } from './PoliceAccident';
import { PoliceCheck } from './PoliceCheck';

const site = { x: 400, z: 0, edge: 3, heading: 0, street: 'Zkušební', width: 7, meters: 400 };
vi.mock('./incidentSites', async load => ({ ...await load<typeof import('./incidentSites')>(), pickIncident: () => site }));

function setup() {
  const incidents = new Set<string>(), walls = new Map<string, unknown[]>(), cars: Vehicle[] = [];
  const pos = { x: 390, z: 0 };
  const ctx = {
    cityPos: pos, outdoors: true, canTravel: true, scene: new Scene(), time: {}, hud: { notify: vi.fn() }, input: { uiOpen: false },
    offerInteraction: vi.fn(), player: { workPose: null }, world: { travelReady: () => true },
    collision: { streetAt: () => ({ y: 0 }), resolve: (x: number, z: number) => ({ x, z }), addSegs: (k: string, s: unknown[]) => walls.set(k, s), removeTile: (k: string) => walls.delete(k) },
  } as unknown as GameCtx;
  const traffic = { addIncident: (o: { owner: string }) => incidents.add(o.owner), releaseOwner: (o: string) => incidents.delete(o), dispatch: vi.fn(() => null) };
  const fleet = { current: null, addVehicle: (v: Vehicle) => cars.push(v), removeVehicle: (v: Vehicle) => cars.splice(cars.indexOf(v), 1) };
  const people = { add: () => 1, remove: vi.fn() }, maps = { setMissionPoint: vi.fn() };
  const graph = { allowed: () => true };
  const accident = new PoliceAccident(ctx, traffic as never, { dress: null, watchScene: () => () => {} } as never, people as never, maps as never, fleet as never,
    () => graph as never, { send: vi.fn() } as never, () => null, vi.fn());
  const police = Object.create(PoliceCheck.prototype) as PoliceCheck;
  Object.assign(police, { accident, duty: true, ctx, maps, fleet, traffic, radio: { send: vi.fn() }, intersection: { busy: false, clear: vi.fn(), cancel: vi.fn() }, patrolVehicle: null });
  return { incidents, walls, cars, pos, accident, police };
}
let s: ReturnType<typeof setup>;
beforeEach(() => { s = setup(); });

it('po konci služby během nehody vozy zůstanou překážkou a odklidí se z dohledu', () => {
  expect(s.accident.dispatch()).toBe(true);
  s.police.update(0.1);
  expect(s.cars).toHaveLength(2);
  (s.police as unknown as { endDuty(): void }).endDuty();
  s.police.update(0.1);
  expect(s.cars).toHaveLength(2);
  expect([s.incidents.size, s.walls.size]).toEqual([1, 1]);
  s.pos.x = 0;
  s.police.update(0.1);
  expect(s.cars).toHaveLength(0);
  expect([s.incidents.size, s.walls.size]).toEqual([0, 0]);
});

it('zrušení cestou nic nenechá', () => {
  s.pos.x = 0;
  s.accident.dispatch();
  s.police.update(0.1);
  s.accident.clear();
  expect([s.cars.length, s.incidents.size, s.walls.size]).toEqual([0, 0, 0]);
});

it('vůz, který nenašel mezeru v provozu, drží kolizi, i když ostatní kroky pokračují', () => {
  s.accident.dispatch();
  s.accident.update(0.1);
  Object.assign(s.accident.state!, { step: 'leave', cones: s.accident.state!.layout.cones.length });
  for (let i = 0; i < 60; i++) s.accident.update(1);
  expect(s.accident.state!.step).toBe('collect');
  expect(s.cars).toHaveLength(2);
  expect(s.walls.size).toBe(1);
  s.accident.clear();
  expect(s.incidents.size).toBe(1);
});
