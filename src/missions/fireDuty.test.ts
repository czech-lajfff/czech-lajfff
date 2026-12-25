import { Scene } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { dutyFire, FireCall } from './FireCall';
import { FIRE_TANK_CAPACITY_L } from './fireWater';

const site = { x: 900, z: 0, edge: 3, heading: 0, street: 'Zkušební', width: 6, meters: 900 };
let place: typeof site | null = site;
vi.mock('./incidentSites', async load => ({ ...await load<typeof import('./incidentSites')>(), pickIncident: () => place, nearestHydrant: () => null }));

function setup() {
  const setDuty = vi.fn(), earn = vi.fn(), record = vi.fn(), send = vi.fn(), callFinished = vi.fn(), refuseSecond = vi.fn(() => false);
  const ctx = {
    time: { today: { y: 2026, m: 6, d: 15 }, hours: 12 }, cityPos: { x: 0, z: 0 }, canTravel: true, outdoors: true, scene: new Scene(),
    hud: { notify: vi.fn() }, audio: { stopWaterHiss: vi.fn() }, economy: { earn }, input: { uiOpen: false },
    collision: { removeTile: vi.fn(), addSegs: vi.fn() }, world: { travelReady: () => false }, peds: { watchScene: () => () => {} },
    player: { mode: 'foot', workPose: null, pos: { x: 0, y: 0, z: 0 }, avatar: { setDuty, setWork: vi.fn() } },
  } as unknown as GameCtx;
  const world = new Scene();
  const vehicles = { current: null as Vehicle | null, onExit: [], onImpact: [], deliverySpot: vi.fn(),
    addVehicle: vi.fn((v: Vehicle) => { world.add(v.model.root); }), removeVehicle: vi.fn((v: Vehicle) => { v.model.root.removeFromParent(); }) };
  const call = new FireCall(ctx, vehicles as unknown as VehicleManager, { stop: vi.fn(), release: vi.fn(), setWork: vi.fn(), intensity: 0 } as never,
    { setMissionPoint: vi.fn() }, { refuseSecond, record, radio: { send } as never }, () => ({ nearest: vi.fn() }) as never,
    { close: () => true, reopen: vi.fn(), parkedNear: () => [] });
  call.duty = { available: true, callFinished, phoneOf: () => '<p>Odslouženo</p>' };
  const inner = call as unknown as { truck: Vehicle | null; post: { truck: Vehicle } | null; waterL: number; finish(ok: boolean): void };
  return { call, inner, vehicles, setDuty, earn, record, send, callFinished, refuseSecond, cityPos: ctx.cityPos };
}
beforeEach(() => { place = site; });

describe('hasič ve službě', () => {
  it('v Real life se výjezd v telefonu nevybírá, jinde ano', () => {
    const { call } = setup();
    expect(call.open()[1]).not.toContain('fire:start');
    call.duty = null;
    expect(call.open()[1]).toContain('fire:start');
  });

  it('nástup přistaví vůz a oděv, výjezd jede od vozu a na konci zůstane obojí', () => {
    const { call, inner, vehicles, setDuty, earn, record, send, callFinished } = setup();
    expect(call.begin({ x: 10, z: 5, h: 1 })).toBe(true);
    expect(call.begin({ x: 10, z: 5, h: 1 })).toBe(false);
    const truck = inner.post!.truck;
    expect([call.onCall, call.aboard, truck.beacons]).toEqual([false, false, false]);
    expect(call.dispatch()).toBe(true);
    expect(inner.truck).toBe(truck);
    expect(vehicles.addVehicle).toHaveBeenCalledOnce();
    expect(vehicles.deliverySpot).not.toHaveBeenCalled();
    expect([truck.beacons, truck.siren]).toEqual([true, false]);
    expect(send.mock.lastCall![0]()).toContain('Zkušební');
    expect([call.dispatch(), call.end()]).toEqual([false, false]);
    inner.waterL = 2500;
    vehicles.current = truck;
    call.update(10);
    expect(truck.siren).toBe(true);
    inner.finish(true);
    expect(record).toHaveBeenCalledWith('fire', expect.objectContaining({ pay: 0 }));
    expect(earn).not.toHaveBeenCalled();
    expect(callFinished).toHaveBeenCalledWith('fire', 'done', false);
    expect([call.onCall, call.aboard, truck.beacons, truck.siren]).toEqual([false, true, false, false]);
    expect(truck.payloadKg).toBe(2500);
    expect(setDuty.mock.lastCall![0]).toBe('firefighter');
    expect(vehicles.removeVehicle).not.toHaveBeenCalled();
    // u stanice se nádrž doplní; ve voze službu ukončit nejde
    call.update(1000);
    expect(inner.waterL).toBe(FIRE_TANK_CAPACITY_L);
    expect(call.end()).toBe(false);
    vehicles.current = null;
    expect(call.end()).toBe(true);
    expect(vehicles.removeVehicle).toHaveBeenCalledWith(truck);
    expect(setDuty.mock.lastCall![0]).toBeNull();
  });

  it('bez vhodného místa nebo při jiné práci výjezd nezačne a hráče neruší', () => {
    const { call, refuseSecond } = setup();
    expect(call.dispatch()).toBe(false);
    call.begin({ x: 0, z: 0, h: 0 });
    place = null;
    expect(call.dispatch()).toBe(false);
    place = site;
    refuseSecond.mockReturnValue(true);
    expect([call.dispatch(), call.onCall]).toEqual([false, false]);
  });

  it('zrušený výjezd i potopený vůz ohlásí konec služby', () => {
    const { call, inner, callFinished } = setup();
    call.begin({ x: 0, z: 0, h: 0 });
    call.dispatch();
    expect(call.open()[1]).toContain('fire:cancel');
    call.act('fire:cancel');
    expect(callFinished).toHaveBeenLastCalledWith('fire', 'cancelled', false);
    callFinished.mockClear();
    inner.post!.truck.model.root.removeFromParent();
    call.update(0.1);
    expect(callFinished).toHaveBeenCalledWith('fire', 'cancelled', false);
    expect(call.end()).toBe(true);
  });

  it('výjezd bez posádky čeká a jde odvolat, rozjetý už ne', () => {
    const { call, inner, vehicles, callFinished } = setup();
    call.begin({ x: 0, z: 0, h: 0 });
    expect(call.waiting).toBe(false);
    call.dispatch();
    expect([call.onCall, call.waiting]).toEqual([true, true]);
    call.standDown();
    expect([call.onCall, call.waiting, inner.post!.truck.beacons]).toEqual([false, false, false]);
    expect(callFinished).toHaveBeenLastCalledWith('fire', 'cancelled', true);
    expect(call.dispatch()).toBe(true);
    vehicles.current = inner.post!.truck;
    call.update(0.1);
    vehicles.current = null;
    expect(call.waiting).toBe(false);
    call.standDown();
    expect(call.onCall).toBe(true);
  });

  it('od rozjetého výjezdu hráč odejde, jen když je daleko od vozu i od místa', () => {
    const { call, inner, vehicles, cityPos } = setup();
    call.begin({ x: 0, z: 0, h: 0 });
    call.dispatch();
    vehicles.current = inner.post!.truck;
    call.update(0.1);
    vehicles.current = null;
    const { truck } = inner.post!, at = (p: { x: number; z: number }, dx: number) => { cityPos.x = p.x + dx; cityPos.z = p.z; };
    at(truck.pos, 90);
    expect(call.strayed).toBe(false);
    at(site, 90);
    expect(call.strayed).toBe(false);
    at({ x: Math.max(truck.pos.x, site.x), z: site.z }, 5000);
    expect(call.strayed).toBe(true);
    call.standDown();
    expect([call.onCall, call.strayed]).toEqual([false, false]);
  });

  it('nejčastěji hoří kontejner, pak auto a dům', () => {
    expect([0, 0.49, 0.5, 0.74, 0.75, 0.99].map(dutyFire)).toEqual(['bin', 'bin', 'car', 'car', 'house', 'house']);
  });
});
