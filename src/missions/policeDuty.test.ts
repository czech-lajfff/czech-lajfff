import { CHECK_CASES, type CheckDecision, type RoadsideCheck } from './roadsideCheck';
import { PARK } from '../roads/trafficLogic';
import { Scene } from 'three';
import { expect, it, vi } from 'vitest';
import { impactVelocity } from '../vehicles/vehicleCollision';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { PoliceCheck } from './PoliceCheck';
import { ServiceDuty } from './ServiceDuty';

function setup() {
  const dialog = vi.fn(), earn = vi.fn(), record = vi.fn(), callFinished = vi.fn(), world = new Scene(), setDuty = vi.fn(), finish = vi.fn();
  const fleet = { current: null as Vehicle | null, onImpact: [] as VehicleManager['onImpact'], onExit: [], onExitAttempt: [], deliverySpot: () => undefined,
    addVehicle: vi.fn((v: Vehicle) => { world.add(v.model.root); }), removeVehicle: vi.fn() };
  const maps = { missionPoint: null, setMissionPoint: vi.fn() };
  const ctx = { canTravel: true, outdoors: true, time: { step: 0 }, hud: { notify: vi.fn(), dialog, setPoliceControlPanel: vi.fn() }, economy: { earn }, input: { uiOpen: false }, audio: { say: vi.fn() },
    player: { pos: { x: 0, y: 0, z: 0 }, avatar: { setDuty } }, collision: {}, offerInteraction: vi.fn() };
  const traffic = { cars: [] as unknown[], releaseInspection: vi.fn(), releasePursuit: vi.fn(), releaseOwner: vi.fn() };
  const jobs = { record, refuseSecond: () => false, ratings: {} };
  const police = new PoliceCheck(ctx as never, traffic as never, { list: [], watchScene: () => () => {} } as never, maps as never, {} as never, jobs as never, fleet as never, {} as never, () => null);
  police.service = { available: true, callFinished, finish, ending: false, statusOf: () => 'Odslouženo: 1 h' };
  const inner = police as unknown as { target: unknown; taskSeconds: number; settle(stars: number): void; clear(): void };
  return { police, ctx, inner, fleet, traffic, dialog, earn, record, callFinished, setDuty, finish };
}

it('policista slouží za celou službu: úkony neplatí zvlášť a vůz zůstává', () => {
  const { police, inner, fleet, traffic, dialog, earn, record, callFinished, setDuty, finish } = setup();
  police.menu();
  expect(dialog.mock.lastCall![2]).toEqual([]);
  expect(police.begin({ x: 4, z: 4, h: 0 })).toBe(true);
  expect(police.begin({ x: 4, z: 4, h: 0 })).toBe(false);
  expect([police.active, police.onCall, police.aboard, police.dispatch()]).toEqual([true, false, false, false]);
  police.menu();
  const paid = dialog.mock.lastCall![2].length;
  // uniforma od nástupu, v nabídce odsloužený čas a konec služby
  expect(setDuty.mock.lastCall![0]).toBe('police');
  expect(dialog.mock.lastCall![1]).toContain('Odslouženo: 1 h');
  dialog.mock.lastCall![2].at(-1).action();
  expect(finish).toHaveBeenCalledOnce();
  const car = { park: 2, x: 0, y: 0, z: 0 };
  traffic.cars.push(car);
  inner.target = car;
  inner.taskSeconds = 600;
  police.update(0);
  expect([police.onCall, police.end()]).toEqual([true, false]);
  inner.settle(5);
  inner.clear();
  police.update(0);
  expect(callFinished).toHaveBeenLastCalledWith('police', 'done', true);
  expect(record).toHaveBeenCalledWith('police', expect.objectContaining({ pay: 0 }));
  expect(earn).not.toHaveBeenCalled();
  // zrušený úkon se jen ohlásí
  inner.target = car;
  police.update(0);
  inner.clear();
  police.update(0);
  expect(callFinished).toHaveBeenLastCalledWith('police', 'cancelled', true);
  expect(callFinished).toHaveBeenCalledTimes(2);
  const van = fleet.addVehicle.mock.lastCall![0];
  fleet.current = van;
  expect([police.aboard, police.end()]).toEqual([true, false]);
  fleet.current = null;
  expect(police.end()).toBe(true);
  expect(fleet.removeVehicle).toHaveBeenCalledWith(van);
  // bez placené služby hlídku ukončuje volba v nabídce
  police.service = null;
  (police as unknown as { beginDuty(): void }).beginDuty();
  police.menu();
  expect(dialog.mock.lastCall![2]).toHaveLength(paid);
});

it('o potopený hlídkový vůz policista přijde a služba skončí', () => {
  const { police, fleet, callFinished } = setup();
  police.begin({ x: 4, z: 4, h: 0 });
  police.update(0);
  expect(callFinished).not.toHaveBeenCalled();
  fleet.addVehicle.mock.lastCall![0].model.root.removeFromParent();
  police.update(0);
  expect(callFinished).toHaveBeenCalledWith('police', 'cancelled', false);
});

type Junction = { assignment: unknown; elapsed: number; worked: number; passages: number; finish(): void; conflicts(): number };
/** Odřízená křižovatka: provoz měřený krokem simulace a odpracovaný čas podle hodin se můžou lišit. */
function direct(police: PoliceCheck, worked: number, meanwhile = () => {}) {
  const junction = (police as unknown as { intersection: Junction }).intersection;
  junction.conflicts = () => 0;
  junction.assignment = { x: 90, z: 0 };
  Object.assign(junction, { elapsed: 1800, worked, passages: 200 });
  police.update(0);
  meanwhile();
  junction.finish();
  police.update(0);
}

it('jedna křižovatka v placené službě je jedna výplata, a to od služby', async () => {
  const { police, ctx, earn, record } = setup(), time = Object.assign(ctx.time, { abs: 1000 }), addPay = vi.fn();
  Object.assign(ctx, { cityPos: { x: 0, z: 0 } });
  Object.assign(ctx.hud, { setMission: vi.fn() });
  const station = { id: 'node/1', kind: 'police' as const, door: [0, 0] as [number, number], doorSource: 'osm' as const, drive: { edge: 1, s: 0, x: 0, z: 9 } };
  const duty = new ServiceDuty(ctx as never, { enabled: () => true, held: () => false, sites: async () => ({ version: 1, sites: [station] }), street: () => '', slot: () => ({ x: 4, z: 4, h: 0 }),
    stand: vi.fn(), refuse: () => false, interrupt: vi.fn(), navigate: vi.fn(), addPay, closePhone: vi.fn(), save: vi.fn(), random: () => 0.5 } as never);
  duty.register(police);
  police.service = duty;
  duty.update(0.1);
  await Promise.resolve(); await Promise.resolve();
  expect(duty.start(station)).toBe(true);
  const run = (seconds: number) => { for (let i = 0; i < seconds; i++) { time.abs++; duty.update(1); } };
  direct(police, 1800, () => run(1800));
  expect(earn).not.toHaveBeenCalled();
  expect(record).toHaveBeenCalledOnce();
  expect(record).toHaveBeenCalledWith('police', { stars: expect.any(Number), pay: 0, tip: 0 });
  expect(record.mock.lastCall![1].stars).toBeGreaterThan(0);
  expect(duty.state!.calls).toBe(1);
  duty.finish();
  run(20);
  expect(duty.active).toBe(false);
  // půl hodiny za 324 Kč/h
  expect(earn).toHaveBeenCalledOnce();
  expect(earn.mock.lastCall![0]).toBe(162);
  expect(addPay).toHaveBeenCalledWith('police', 162);
});

it('mimo placenou službu se za křižovatku platí odpracovaný čas', () => {
  const { police, earn, record } = setup();
  police.service = null;
  (police as unknown as { beginDuty(): void }).beginDuty();
  direct(police, 1200);
  // 20 minut podle hodin, ne 30 minut měřeného provozu
  expect(record).toHaveBeenCalledWith('police', expect.objectContaining({ pay: 108 }));
  expect(earn).toHaveBeenCalledOnce();
  expect(earn).toHaveBeenCalledWith(108, expect.stringContaining('324'));
});

function patrol(paid = false) {
  const s = setup();
  const car = Object.assign({} as Vehicle, { kind: 'police', speed: 10, heading: 0, pos: { x: 0, y: 0, z: 0 }, model: { root: { parent: {} } } });
  const target = { x: 0, y: 0, z: 7, h: 0, park: Number(PARK.none) };
  s.fleet.current = car;
  s.traffic.cars.push(target);
  Object.assign(s.traffic, { beginPursuit: () => true });
  Object.assign(s.ctx.collision, { rayDistance: () => Infinity });
  Object.assign(s.police, { duty: true, paid, patrolVehicle: car, radio: { send: vi.fn() } });
  const task = s.police as unknown as {
    beginPursuit(): void; check: RoadsideCheck;
    decide(c: unknown, check: RoadsideCheck, decision: CheckDecision): void;
  };
  const hit = () => s.fleet.onImpact[0](car, 8, 1);
  return { ...s, car, target, task, hit };
}

it('za chybný postup ubude hvězda, náraz na volné jízdě ani do stojícího vozu se nepočítá', () => {
  const { car, target, task, hit, inner, record, fleet } = patrol();
  hit();
  target.park = PARK.stopped;
  const check = { kind: CHECK_CASES[0], fine: 0 };
  inner.target = target;
  car.speed = 0;
  hit();
  fleet.current = null;
  car.speed = 10;
  hit();
  task.decide(target, check, 'release');
  inner.target = target;
  task.decide(target, check, 'fine');
  task.decide(target, check, 'release');
  expect(record.mock.calls.map(c => c[1].stars)).toEqual([5, 4]);
});

it.each([false, true])('náraz ukončí výjezd jednou, mzdu nekrátí a další úkon je čistý (služba %s)', paid => {
  const { task, inner, hit, police, record, earn, callFinished, ctx } = patrol(paid);
  task.beginPursuit();
  inner.taskSeconds = 1200;
  hit();
  police.update(0.1);
  police.update(0.1);
  expect(record).toHaveBeenCalledOnce();
  expect(record).toHaveBeenCalledWith('police', { stars: 3, pay: paid ? 0 : 108, tip: 0, cancelled: true });
  expect(ctx.hud.notify.mock.lastCall![0]).toContain('3/5');
  expect(earn).toHaveBeenCalledTimes(paid ? 0 : 1);
  if (paid) expect(callFinished).toHaveBeenCalledWith('police', 'cancelled', true);
  inner.settle(5);
  expect(record.mock.lastCall![1].stars).toBe(5);
});

it.each([[0.7, 5], [1, 4]])('odstup po %s s v kuse se přenese do kontroly nejvýš jednou', (seconds, stars) => {
  const { task, target, police, record } = patrol();
  task.beginPursuit();
  police.update(seconds);
  target.z = 25;
  police.update(0.1);
  target.z = 7;
  police.update(seconds);
  target.park = PARK.stopped;
  police.update(0.1);
  expect(record).not.toHaveBeenCalled();
  task.decide(target, task.check, task.check.kind.right[0]);
  expect(record.mock.lastCall![1].stars).toBe(stars);
});

it('ztráta vozidla zachová mzdu bez hodnocení', () => {
  const { task, inner, traffic, police, record, earn } = patrol();
  task.beginPursuit();
  inner.taskSeconds = 1200;
  traffic.cars.length = 0;
  police.update(6);
  expect(earn).toHaveBeenCalledWith(108, expect.any(String));
  expect(record).not.toHaveBeenCalled();
});

it('u zdi rozhoduje rychlost hlídky před odrazem, nikoli malá rychlost po něm', () => {
  const { task, car, fleet, police, record } = patrol();
  task.beginPursuit();
  const response = impactVelocity(0, 8, 0, -1, 1500);
  car.speed = response.vz;
  expect(Math.abs(car.speed)).toBeLessThan(0.5);
  fleet.onImpact[0](car, response.normalSpeed, 0.5, {
    speedBefore: 8, force: response.impulse, normal: { x: 0, z: -1 }, location: { x: 0, y: 0, z: 1 },
  });
  police.update(0.1);
  expect(record).toHaveBeenCalledWith('police', { stars: 3, pay: 0, tip: 0, cancelled: true });
});

it('cizí náraz do stojící hlídky se nepočítá ani po odstrčení vozu', () => {
  const { car, fleet, inner, record, target } = patrol();
  inner.target = target;
  car.speed = -2;
  fleet.onImpact[0](car, 8, 1, {
    speedBefore: 0, force: 3000, normal: { x: 0, z: -1 }, location: { x: 0, y: 0, z: 1 },
  });
  inner.settle(5);
  expect(record).toHaveBeenCalledWith('police', { stars: 5, pay: 0, tip: 0 });
});
