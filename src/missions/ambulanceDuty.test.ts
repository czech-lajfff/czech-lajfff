import { Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { AmbulanceJob } from './AmbulanceJob';
import type { RoadMissions } from './RoadMissions';

const site = { x: 900, z: 0, edge: 3, heading: 0, street: 'Zkušební', width: 6, meters: 900 };
let free = true;
vi.mock('./AmbulanceScene', () => ({ AmbulanceScene: class { clear() {} update() {} } }));
vi.mock('./emsDispatch', async load => ({ ...await load<typeof import('./emsDispatch')>(),
  emsDispatch: () => free ? { kind: { id: 'ems.kind', urgent: true, checks: [], transport: true }, steps: ['drive'], site, hospital: { ...site, label: 'x' }, spec: {} } : null }));

interface Hooks { rate(m: { clock: number; limit: number }): { pay: number; protectedPay: number }; end(m: { state: string }, payout: number): void }

function setup() {
  const setDuty = vi.fn(), earn = vi.fn(), send = vi.fn(), callFinished = vi.fn(), setPoint = vi.fn(), notify = vi.fn(), offers: { action(): void }[] = [];
  const ctx = { time: { today: { y: 2026, m: 6, d: 15 }, hours: 12 }, hud: { notify }, economy: { earn }, input: { uiOpen: false, isDown: () => false },
    offerInteraction: (o: { action(): void }) => { offers.push(o); }, player: { mode: 'foot', workPose: null, pos: { x: 0, z: 0 }, avatar: { setDuty, setWork: vi.fn() } } } as unknown as GameCtx;
  const world = new Scene();
  const vm = { current: null as Vehicle | null, addVehicle: vi.fn((v: Vehicle) => { world.add(v.model.root); }), removeVehicle: vi.fn((v: Vehicle) => { v.model.root.removeFromParent(); }) };
  let hooks: Hooks | null = null;
  const jobs = { current: null as { id: string; step: number } | null, busy: vi.fn(() => false), ratings: {}, radio: { send },
    start: vi.fn((_: string, __: unknown, h: Hooks) => { hooks = h; jobs.current = { id: 'ems:1', step: 0 }; return true; }) };
  const job = new AmbulanceJob(ctx, vm as unknown as VehicleManager, jobs as unknown as RoadMissions, [null, null, null, () => ({ temp: 15 })] as never,
    () => ({}) as never, () => [], () => null, setPoint);
  job.duty = { available: true, callFinished };
  const finish = (state: string) => { jobs.current = null; hooks!.end({ state }, 0); };
  return { job, vm, jobs, setDuty, earn, send, callFinished, setPoint, notify, offers, finish, hooks: () => hooks! };
}

describe('záchranář ve službě', () => {
  it('výjezd čeká na posádku ve voze, neplatí se zvlášť a sanitka i oděv zůstanou', async () => {
    const { job, vm, jobs, setDuty, earn, send, callFinished, setPoint, finish, hooks } = setup();
    expect(job.begin({ x: 5, z: 5, h: 0 })).toBe(true);
    const van = vm.addVehicle.mock.lastCall![0];
    expect([job.onCall, job.aboard, van.beacons]).toEqual([false, false, false]);
    expect(job.dispatch()).toBe(true);
    expect([job.onCall, van.beacons, van.siren]).toEqual([true, true, false]);
    expect(setPoint.mock.lastCall![0]).toMatchObject({ x: 5, z: 5 });
    expect([job.dispatch(), job.end()]).toEqual([false, false]);
    job.update(0.1);
    expect(jobs.start).not.toHaveBeenCalled();
    vm.current = van;
    job.update(0.1);
    await vi.waitFor(() => expect(jobs.start).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(van.siren).toBe(true));
    expect(setPoint.mock.lastCall![0]).toBeNull();
    expect(send).toHaveBeenCalledOnce();
    expect(hooks().rate({ clock: 1800, limit: 3600 })).toMatchObject({ pay: 0, protectedPay: 0 });
    finish('done');
    expect(callFinished).toHaveBeenCalledWith('ambulance', 'done', false);
    expect(earn).not.toHaveBeenCalled();
    expect([job.onCall, job.aboard, van.beacons, van.siren]).toEqual([false, true, false, false]);
    expect(setDuty.mock.lastCall![0]).toBe('ems');
    expect(job.end()).toBe(false);
    vm.current = null;
    expect(job.end()).toBe(true);
    expect(vm.removeVehicle).toHaveBeenCalledWith(van);
    expect(setDuty.mock.lastCall![0]).toBeNull();
  });

  it('výzva bez posádky čeká a jde odvolat, rozjetá už ne', async () => {
    const { job, vm, jobs, setPoint, callFinished } = setup();
    job.begin({ x: 0, z: 0, h: 0 });
    const van = vm.addVehicle.mock.lastCall![0];
    job.dispatch();
    expect([job.onCall, job.waiting]).toEqual([true, true]);
    job.standDown();
    expect([job.onCall, job.waiting, van.beacons]).toEqual([false, false, false]);
    expect(setPoint.mock.lastCall![0]).toBeNull();
    expect(callFinished).not.toHaveBeenCalled();
    job.dispatch();
    vm.current = van;
    job.update(0.1);
    await vi.waitFor(() => expect(jobs.start).toHaveBeenCalledOnce());
    vm.current = null;
    expect(job.waiting).toBe(false);
    job.standDown();
    expect(job.onCall).toBe(true);
  });

  it('bez výzvy se nic nestane; zrušený výjezd i ztracená sanitka službu ukončí', async () => {
    const { job, vm, jobs, callFinished, finish } = setup();
    job.begin({ x: 0, z: 0, h: 0 });
    free = false;
    expect([job.dispatch(), job.onCall]).toEqual([false, false]);
    free = true;
    job.dispatch();
    vm.current = vm.addVehicle.mock.lastCall![0];
    job.update(0.1);
    await vi.waitFor(() => expect(jobs.start).toHaveBeenCalledOnce());
    finish('failed');
    expect(callFinished).toHaveBeenLastCalledWith('ambulance', 'cancelled', false);
    callFinished.mockClear();
    vm.current = null;
    job.dispatch();
    vm.addVehicle.mock.lastCall![0].model.root.removeFromParent();
    job.update(0.1);
    expect(callFinished).toHaveBeenCalledWith('ambulance', 'cancelled', false);
    expect([job.onCall, job.end()]).toEqual([false, true]);
  });

  it('mimo službu pošle v Real life na stanoviště, jinde výjezd nabídne', async () => {
    const { job, vm, jobs, offers, notify } = setup();
    vm.current = { kind: 'ambulance', speed: 0, pos: { x: 0, z: 0 }, model: { root: {} } } as unknown as Vehicle;
    job.update(0.1);
    offers.at(-1)!.action();
    expect(notify).toHaveBeenCalledOnce();
    job.duty = null;
    job.update(0.1);
    offers.at(-1)!.action();
    await vi.waitFor(() => expect(jobs.start).toHaveBeenCalledOnce());
  });
});
