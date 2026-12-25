import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { VehicleManager, Vehicle } from '../vehicles/Vehicles';
import { Maps } from '../ui/Maps';
import { RoadMissions, type OrderHooks } from './RoadMissions';

function setup() {
  const pos = { x: 0, z: 0 }, taxi = { kind: 'taxi', model: { root: { uuid: 'taxi1' } }, pos, speed: 0, heading: 0 };
  const ctx = { outdoors: true, canTravel: false, player: { mode: 'vehicle', pos, godMode: false, setCareerRanks: vi.fn() },
    input: { bindings: { KeyE: 'KeyL' }, isDown: () => true }, hud: { setMission: vi.fn() } };
  const vm = { current: taxi, onImpact: [], onEnter: [] as ((v: Vehicle) => void)[], onExit: [] as ((v: Vehicle) => void)[] };
  // Bez DOM konstruktoru; používáme skutečné rozlišení osobního a služebního cíle.
  const maps = Object.create(Maps.prototype) as Maps;
  const jobs = new RoadMissions(ctx as unknown as GameCtx, vm as unknown as VehicleManager, maps,
    () => !ctx.outdoors, () => false);
  const end = vi.fn(), hooks: OrderHooks = {
    target: () => ({ ...pos, label: 'cíl' }), timer: m => m.clock, rate: () => ({ stars: 4, pay: 60, tip: 9 }),
    step: vi.fn(), end,
  };
  const start = () => jobs.start('taxi', { objectives: [{ kind: 'interactHold', at: { ...pos, radius: 5 }, seconds: 2 }],
    limit: 5, base: 60 }, hooks);
  return { ctx, vm, maps, jobs, end, start };
}

describe('napojení práce na hru', () => {
  it('zapíše dokončený výjezd sanitky do oddělené kariéry', () => {
    const { jobs, vm, end } = setup();
    const ambulance = vm.current;
    ambulance.kind = 'ambulance';
    const hooks: OrderHooks = {
      target: () => ({ x: 0, z: 0, label: 'nemocnice' }), timer: m => m.clock,
      confirm: () => true, step: vi.fn(), end, rate: () => ({ stars: 4, pay: 0, tip: 0 }),
    };
    expect(jobs.start('ambulance', { objectives: [{ kind: 'confirm' }], limit: 30, base: 0 }, hooks)).toBe(true);
    jobs.update(1);
    expect(jobs.ratings.ambulance).toMatchObject({ completed: 1, stars: 4, pay: 0, tips: 0,
      career: { recent: [4], bestStars: 4, bestPay: 0 } });
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ state: 'done' }), 0);
  });

  it('obnovitelné zakázky sdílejí panel a brání souběhu s výjezdem', () => {
    const { jobs, start } = setup();
    const job = { active: true, title: 'Průvodce', panel: () => 'úkol', loadJob: vi.fn(), saveJob: () => ({}) };
    jobs.registerResumable(job);
    const courier = { deliveries: 3, earned: 120, ratingSum: 13, last: null };
    const saved = jobs.saveJobs(courier);
    jobs.loadResumable(saved);
    expect(job.loadJob).toHaveBeenCalledWith(saved);
    expect(saved.stats.courier).toBe(courier);
    expect(jobs.panel()).toBe('úkol');
    expect(jobs.activeTitle()).toBe('Průvodce');
    expect(jobs.busy(job)).toBe(false);
    expect(start()).toBe(false);
    job.active = false;
    expect(start()).toBe(true);
    expect(jobs.busy(job)).toBe(true);
  });
  it('opilá nebo vyčerpaná postava novou práci nezačne, rozdělanou z uložení ano', () => {
    const { jobs, ctx, start, end } = setup(), refuseUnfit = vi.fn(() => true);
    Object.assign(ctx, { refuseUnfit });
    expect(start()).toBe(false);
    expect(jobs.current).toBeNull();
    const hooks: OrderHooks = { target: () => ({ x: 0, z: 0, label: 'cíl' }), timer: m => m.clock, confirm: () => false, step: vi.fn(), end, rate: () => ({ stars: 4, pay: 0, tip: 0 }) };
    expect(jobs.start('taxi', { objectives: [{ kind: 'confirm' }], limit: 30, base: 0 }, hooks, { step: 0, clock: 5 })).toBe(true);
    expect(refuseUnfit).toHaveBeenCalledTimes(1);
    ctx.outdoors = false;
    jobs.interrupt();
    refuseUnfit.mockReturnValue(false);
    ctx.outdoors = true;
    expect(start()).toBe(true);
  });
  it('výjezd přidělený ve službě se kvůli únavě neodmítne, cizí práce ano', () => {
    const { jobs, ctx, vm, start, end } = setup(), refuseUnfit = vi.fn(() => true);
    Object.assign(ctx, { refuseUnfit });
    const duty = { active: true, kind: 'fire' as 'fire' | 'ambulance', title: 'Služba', panel: () => '', loadJob: vi.fn(), saveJob: () => ({}) };
    jobs.registerDuty(duty);
    vm.current.kind = 'ambulance';
    const hooks: OrderHooks = { target: () => ({ x: 0, z: 0, label: 'cíl' }), timer: m => m.clock, confirm: () => false, step: vi.fn(), end, rate: () => ({ stars: 4, pay: 0, tip: 0 }) };
    const call = () => jobs.start('ambulance', { objectives: [{ kind: 'confirm' }], limit: 30, base: 0 }, hooks);
    expect(call()).toBe(false);
    duty.kind = 'ambulance';
    expect(start()).toBe(false);
    expect(call()).toBe(true);
    expect(refuseUnfit).not.toHaveBeenCalled();
  });
  it('přijetí jen v povoleném režimu, panel ukazuje držení; zúčtování jen jednou', () => {
    const { ctx, jobs, end, start, maps } = setup();
    ctx.outdoors = false;
    expect(start()).toBe(false);
    ctx.outdoors = true;
    expect(start()).toBe(true);
    expect(start()).toBe(false);
    maps.waypoint = { x: 10, z: 20, label: 'osobní' };
    maps.setMissionPoint('stará směna', null);
    expect(maps.waypoint?.label).toBe('cíl');
    jobs.update(1);
    expect(jobs.panel()).toMatchObject({ hold: 50, holdKey: 'L', title: 'Taxi', step: expect.stringContaining('1/1'), details: expect.stringContaining('0:01') });
    jobs.update(1);
    jobs.update(1);
    expect(jobs.panel()).toBeNull();
    expect(maps.missionPoint).toBeNull();
    expect(maps.waypoint?.label).toBe('osobní');
    expect(end).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ state: 'done' }), 69);
  });
  it('účtuje průjezd červené během výjezdu, nikoli při skoku na mapě', () => {
    const { jobs, vm, start } = setup();
    jobs.redCrossing = () => true;
    start();
    vm.current.pos.z = 100;
    jobs.update(0.5);
    expect(jobs.current?.redLights).toBe(0);
    vm.current.pos.z += 0.1;
    jobs.update(0.5);
    expect(jobs.current?.redLights).toBe(1);
    jobs.interrupt();
    expect(jobs.ratings).toEqual({});
  });
  it.each(['metro', 'interiér', 'MHD', 'letadlo', 'jiné vozidlo', 'potopení'])('%s uvolní vlastníka bez výplaty', change => {
    const { ctx, vm, maps, jobs, end, start } = setup();
    start();
    if (change === 'metro') ctx.outdoors = false;
    if (change === 'interiér') ctx.player.mode = 'interior';
    if (change === 'MHD') ctx.player.mode = 'transit';
    if (change === 'letadlo') vm.current.kind = 'plane';
    if (change === 'jiné vozidlo') vm.current.model.root.uuid = 'taxi2';
    if (change === 'potopení') vm.onExit[0](vm.current as unknown as Vehicle);
    jobs.update(2);
    expect(maps.missionPoint).toBeNull();
    expect(jobs.interrupted).toBeNull();
    expect(end).toHaveBeenCalledWith(expect.objectContaining({ state: 'failed' }), 0);
  });
});

describe('dávka kurýra', () => {
  const spec = { objectives: [{ kind: 'confirm' }, { kind: 'confirm' }, { kind: 'confirm' }] as const,
    limit: 30, base: 0 };
  const makeHooks = (): OrderHooks => ({
    target: () => ({ x: 0, z: 0, label: 'zásilka' }), timer: m => m.clock,
    rate: () => ({ stars: 5, pay: 80, tip: 13 }), confirm: () => true, step: vi.fn(), end: vi.fn(),
  });

  it('účtuje střet jen na první zásilce a zachová jízdu při sesednutí', () => {
    const { jobs, vm, ctx } = setup(), hooks = makeHooks();
    vm.current.kind = 'ebike';
    const bike = vm.current as unknown as Vehicle;
    expect(jobs.start('courier', spec, hooks)).toBe(true);
    jobs.update(1);
    const fleet = vm as unknown as VehicleManager;
    for (const impact of fleet.onImpact) impact(bike, 8, 1);
    ctx.player.mode = 'foot';
    ctx.canTravel = true;
    fleet.current = null;
    vm.onExit[0](bike);
    jobs.update(1);
    expect(jobs.ratings.courier).toMatchObject({ completed: 1, stars: 3, pay: 64, tips: 0 });
    expect(jobs.interrupted).toMatchObject({ kind: 'courier', step: 2 });
    jobs.update(1);
    jobs.update(1);
    expect(jobs.ratings.courier).toMatchObject({ completed: 2, stars: 8, pay: 144, tips: 13 });
    expect(hooks.end).toHaveBeenCalledTimes(1);
    expect(hooks.end).toHaveBeenCalledWith(expect.objectContaining({ state: 'done' }), 93);
  });

  it.each(['taxi', 'ambulance'])('pěší kurýr může použít auto, přechod na %s zakázku přeruší', kind => {
    const { ctx, vm, jobs } = setup(), hooks = makeHooks();
    ctx.player.mode = 'foot';
    ctx.canTravel = true;
    const vehicle = vm.current;
    const fleet = vm as unknown as VehicleManager;
    fleet.current = null;
    expect(jobs.start('courier', spec, hooks)).toBe(true);
    ctx.player.mode = 'vehicle';
    ctx.canTravel = false;
    vm.current = vehicle;
    vm.current.kind = 'car';
    vm.onEnter[0](vm.current as unknown as Vehicle);
    expect(jobs.current?.kind).toBe('courier');
    vm.current.kind = kind;
    vm.onEnter[0](vm.current as unknown as Vehicle);
    expect(jobs.current).toBeNull();
    expect(hooks.end).toHaveBeenCalledWith(expect.objectContaining({ failure: 'cancelled' }), 0);
    expect(jobs.ratings).toEqual({});
    expect(jobs.start('courier', spec, hooks)).toBe(false);
  });
});
