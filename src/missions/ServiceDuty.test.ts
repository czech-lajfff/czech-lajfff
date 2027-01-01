import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { ServiceSite } from '../data/services';
import { setLanguage } from '../i18n';
import { sanitizeJobs } from '../save/jobs';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Maps } from '../ui/Maps';
import { RoadMissions } from './RoadMissions';
import { ServiceDuty, TURNOUT_LIMIT, type DutyHost } from './ServiceDuty';
import { ABSENCE_LIMIT } from './serviceDutyLogic';

const station: ServiceSite = { id: 'node/13970697044', kind: 'fire', door: [0, 0], doorSource: 'osm', drive: { edge: 1, s: 0, x: 0, z: 9 } };

async function setup(jobs?: Parameters<ServiceDuty['loadJob']>[0], sites = [station]) {
  const cityPos = { x: 3, z: 0 }, notify = vi.fn(), dialog = vi.fn(), earn = vi.fn(), offers: { label: string; action(): void }[] = [];
  const time = { abs: 1000 };
  const ctx = { cityPos, time, canTravel: true, player: { godMode: false }, hud: { notify, dialog, setMission: vi.fn() }, economy: { earn },
    offerInteraction: (o: { label: string; action(): void }) => offers.push(o) } as unknown as GameCtx;
  const host = { kind: 'fire' as const, onCall: false as boolean, aboard: false as boolean, begin: vi.fn(() => true), dispatch: vi.fn(() => true), end: vi.fn(() => true) } satisfies DutyHost;
  const deps = { enabled: () => true, sites: async () => ({ version: 1 as const, sites }), street: () => 'Sokolská', slot: vi.fn((): { x: number; z: number; h: number } | null => ({ x: 5, z: 9, h: 0 })),
    stand: vi.fn(), refuse: vi.fn(() => false), held: vi.fn(() => false), interrupt: vi.fn(), navigate: vi.fn(), addPay: vi.fn(), closePhone: vi.fn(), save: vi.fn(), random: () => 0.5 };
  const duty = new ServiceDuty(ctx, deps);
  duty.register(host);
  duty.loadJob(jobs);
  duty.update(0.1);
  await Promise.resolve(); await Promise.resolve();
  const run = (seconds: number) => { for (let s = 0; s < seconds; s++) { time.abs++; duty.update(1); } };
  return { cityPos, time, ctx, notify, dialog, earn, offers, host, deps, duty, run };
}

describe('služba na stanici', () => {
  beforeEach(() => setLanguage('cs'));

  it('nastoupí u vchodu, platí čekání a vyplatí jednou', async () => {
    const { duty, offers, host, run, earn, deps, dialog } = await setup();
    duty.update(0.1);
    offers.at(-1)!.action();
    expect(host.begin).toHaveBeenCalledWith({ x: 5, z: 9, h: 0 });
    expect(duty.kind).toBe('fire');
    run(3600);
    expect(duty.panel()).toBe('Hasič ve službě · 1:00 · 339\u00a0Kč');
    duty.finish();
    run(20);
    expect(earn).toHaveBeenCalledTimes(1);
    expect(earn.mock.calls[0][0]).toBe(339);
    expect(deps.addPay).toHaveBeenCalledWith('fire', 339);
    expect(dialog.mock.calls[0][1]).toContain('Odslouženo: 1\u00a0h\u00a00\u00a0min');
    expect(duty.active).toBe(false);
  });

  it('odchod hned oznámí a po 15 minutách službu ukončí s výplatou', async () => {
    const { duty, cityPos, run, notify, earn } = await setup();
    duty.start(station);
    run(3600);
    cityPos.x = 200;
    run(1);
    expect(notify).toHaveBeenLastCalledWith('Placení je přerušené, vrať se do 15 minut.', 'bad', 9000);
    run(ABSENCE_LIMIT + 5);
    expect(duty.active).toBe(false);
    expect(earn.mock.calls[0][0]).toBe(339);
  });

  it('zadržení na vlastní stanici se neplatí a po propuštění služba pokračuje', async () => {
    const { duty, deps, host, run, notify } = await setup();
    duty.start(station);
    run(60);
    deps.held.mockReturnValue(true);
    run(300);
    expect(duty.state!.paid).toBe(60);
    expect(notify).toHaveBeenLastCalledWith('Placení je přerušené, dokud policie nevyřeší tvůj případ.', 'bad', 9000);
    host.onCall = true;
    run(10);
    expect(duty.state!.paid).toBe(60);
    host.onCall = false;
    deps.held.mockReturnValue(false);
    run(10);
    expect(duty.state!.paid).toBe(70);
  });

  it('cesta pěšky ke vzdálenějšímu vozu placení nepřeruší', async () => {
    const { duty, deps, cityPos, run, notify } = await setup();
    deps.slot.mockReturnValueOnce({ x: 95, z: 0, h: 0 });
    duty.start(station);
    cityPos.x = 98;
    run(5);
    expect(duty.state!.paid).toBe(5);
    cityPos.x = 120;
    run(1);
    expect(notify).toHaveBeenLastCalledWith('Placení je přerušené, vrať se do 15 minut.', 'bad', 9000);
  });

  it('kde vůz nemá stát u vchodu, služba není a hráč se dozví o jiné stanici', async () => {
    const far: ServiceSite = { ...station, id: 'node/1', door: [900, 0], drive: { edge: 2, s: 0, x: 900, z: 61 } };
    const { duty, cityPos, notify, offers, deps, run } = await setup(undefined, [far, station]);
    cityPos.x = 900;
    offers.length = 0;
    run(3);
    expect(duty.start(far)).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toContain('Sokolská, 900');
    offers.at(-1)!.action();
    expect(deps.navigate).toHaveBeenCalledWith({ x: 0, z: 0 }, 'fire');
    duty.act('go:fire');
    expect(deps.navigate).toHaveBeenLastCalledWith({ x: 0, z: 0 }, 'fire');
    cityPos.x = 500;
    run(1);
    cityPos.x = 900;
    run(1);
    expect(notify).toHaveBeenCalledTimes(2);
    // po opravě vchodu v datech se služba zapne sama
    far.drive.z = 60;
    expect(duty.start(far)).toBe(true);
  });

  it('nenastoupený výjezd se platí jen u stanice, propadne a odchod službu ukončí', async () => {
    const { duty, host, cityPos, run, notify, earn } = await setup();
    const call = Object.assign(host, { waiting: false, standDown: vi.fn(() => { call.onCall = call.waiting = false; }) });
    duty.start(station);
    call.onCall = call.waiting = true;
    run(60);
    expect(duty.state!.paid).toBe(60);
    cityPos.x = 500;
    run(TURNOUT_LIMIT - 60);
    expect(duty.state!.paid).toBe(60);
    expect(call.standDown).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenLastCalledWith('Na výjezd nikdo nenastoupil, převzala ho jiná posádka.', 'info', 7000);
    call.onCall = call.waiting = true;
    run(ABSENCE_LIMIT - TURNOUT_LIMIT + 60 + 2);
    expect(duty.active).toBe(false);
    expect(call.onCall).toBe(false);
    expect(earn.mock.calls.map(c => c[0])).toEqual([Math.round(339 / 60)]);
    // ukončení na přání výzvu zruší hned, rozjetý výjezd počká
    cityPos.x = 3;
    duty.start(station);
    call.onCall = call.waiting = true;
    duty.finish();
    run(1);
    expect([duty.active, call.onCall]).toEqual([false, false]);
    duty.start(station);
    call.onCall = true;
    duty.finish();
    run(1);
    expect(duty.active).toBe(true);
  });

  it('odchod od rozjetého výjezdu placení zastaví, návrat ho obnoví a dlouhá nepřítomnost výjezd i službu ukončí', async () => {
    const { duty, host, cityPos, run } = await setup();
    const call = Object.assign(host, { strayed: false, standDown: vi.fn(() => { call.onCall = call.strayed = false; }) });
    duty.start(station);
    cityPos.x = 500;
    call.onCall = true;
    run(60);
    expect(duty.state!.paid).toBe(60);
    call.strayed = true;
    run(120);
    expect([duty.state!.paid, duty.state!.away]).toEqual([60, 120]);
    call.strayed = false;
    run(30);
    expect([duty.state!.paid, duty.state!.away]).toEqual([90, 0]);
    call.strayed = true;
    run(ABSENCE_LIMIT + 2);
    expect(call.standDown).toHaveBeenCalledOnce();
    expect([duty.active, call.onCall]).toEqual([false, false]);
  });

  it('opuštěný výjezd se neplatí ani u stanice a po 15 minutách skončí i se službou', async () => {
    const { duty, host, run, notify } = await setup();
    const call = Object.assign(host, { strayed: false, standDown: vi.fn(() => { call.onCall = call.strayed = false; }) });
    duty.start(station);
    call.onCall = call.strayed = true;
    run(60);
    expect([duty.state!.paid, duty.state!.away]).toEqual([0, 60]);
    expect(notify).toHaveBeenLastCalledWith('Placení je přerušené, jsi moc daleko od výjezdu. Vrať se k vozu do 15 minut.', 'bad', 9000);
    run(ABSENCE_LIMIT);
    expect(call.standDown).toHaveBeenCalledOnce();
    expect([duty.active, call.onCall]).toEqual([false, false]);
  });

  it.each([
    ['o krok dál od vchodu, když nastoupí na kraji dosahu', 58, 5, 68],
    ['až k vozu daleko od vchodu', 3, 100, 113],
  ])('postoj po nástupu placení nepřeruší: %s', async (_, from, slot, to) => {
    const { duty, deps, cityPos, run } = await setup();
    cityPos.x = from;
    deps.slot.mockReturnValueOnce({ x: slot, z: 0, h: 0 });
    deps.stand.mockImplementationOnce(() => { cityPos.x = to; });
    duty.start(station);
    run(60);
    expect([duty.state!.paid, duty.state!.away]).toEqual([60, 0]);
  });

  it('bez místa pro vůz, s jinou prací nebo daleko od stanice nenastoupí', async () => {
    const { duty, deps, host, cityPos } = await setup();
    deps.slot.mockReturnValueOnce(null);
    expect(duty.start(station)).toBe(false);
    deps.refuse.mockReturnValueOnce(true);
    expect(duty.start(station)).toBe(false);
    cityPos.x = 80;
    expect(duty.start(station)).toBe(false);
    expect(host.begin).not.toHaveBeenCalled();
  });

  it('výjezd přeruší čekání; konec během něj počká na dokončení', async () => {
    const { duty, deps, host, run, earn } = await setup();
    duty.start(station);
    run(Math.ceil(duty.state!.nextCall!) + 1);
    expect(deps.interrupt).toHaveBeenCalledTimes(1);
    expect(host.dispatch).toHaveBeenCalledTimes(1);
    host.onCall = true;
    duty.finish();
    run(60);
    expect(earn).not.toHaveBeenCalled();
    host.onCall = false;
    duty.callFinished('fire', 'done', false);
    expect(duty.state!.calls).toBe(1);
    run(1);
    expect(earn).toHaveBeenCalledTimes(1);
  });

  it('odmítnutý výjezd hráče od odpočinku nevyruší', async () => {
    const { duty, deps, host, run } = await setup();
    duty.start(station);
    host.dispatch.mockReturnValueOnce(false);
    run(Math.ceil(duty.state!.nextCall!) + 1);
    expect(host.dispatch).toHaveBeenCalledTimes(1);
    expect(deps.interrupt).not.toHaveBeenCalled();
    run(31);
    expect(host.dispatch).toHaveBeenCalledTimes(2);
    expect(deps.interrupt).toHaveBeenCalledTimes(1);
  });

  it('platí skutečný čas i při pomalém vykreslování, ale ne pauzu', async () => {
    const { duty, time } = await setup();
    duty.start(station);
    duty.update(0.05);
    for (let i = 0; i < 100; i++) { time.abs += 0.2; duty.update(0.05); }
    expect(duty.state!.paid).toBeCloseTo(20.05, 3);
    time.abs += 3600;
    duty.update(0.05);
    time.abs -= 7200;
    duty.update(0.05);
    expect(duty.state!.paid).toBeCloseTo(20.15, 3);
  });

  it('bez dat o stanicích je zkusí načíst znovu při otevření telefonu', async () => {
    const { ctx, deps, host } = await setup();
    const sites = vi.fn(async (): ReturnType<typeof deps.sites> => ({ version: 1, sites: [station] }));
    sites.mockResolvedValueOnce(null as never);
    const duty = new ServiceDuty(ctx, { ...deps, sites });
    duty.register(host);
    duty.update(0.1);
    await Promise.resolve(); await Promise.resolve();
    duty.update(0.1);
    expect(sites).toHaveBeenCalledTimes(1);
    duty.phoneSection();
    await Promise.resolve(); await Promise.resolve();
    expect(sites).toHaveBeenCalledTimes(2);
    expect(duty.phoneSection()).toContain('start:fire');
  });

  it.each([
    ['odmítnutí', () => Promise.reject(new Error('síť'))],
    ['chybějící soubor', () => Promise.resolve(null as never)],
  ])('po výpadku načte stanice samo i bez telefonu (%s)', async (_kind, fail) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { ctx, deps, host } = await setup();
    const sites = vi.fn(async (): ReturnType<typeof deps.sites> => ({ version: 1, sites: [station] }));
    sites.mockImplementationOnce(fail);
    const duty = new ServiceDuty(ctx, { ...deps, sites });
    duty.register(host);
    duty.update(0.1);
    await new Promise(resolve => setTimeout(resolve, 0));
    duty.update(0.1);
    expect(sites).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 120_000);
    duty.update(0.1);
    await new Promise(resolve => setTimeout(resolve, 0));
    duty.update(0.1);
    expect(sites).toHaveBeenCalledTimes(2);
    expect(duty.phoneSection()).toContain('start:fire');
    vi.useRealTimers();
  });

  it('telefon během samočinného pokusu neposílá druhý požadavek', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { ctx, deps, host } = await setup();
    let finish = (_: Awaited<ReturnType<typeof deps.sites>>) => {};
    const sites = vi.fn((): ReturnType<typeof deps.sites> => new Promise(resolve => { finish = resolve; }));
    sites.mockImplementationOnce(() => Promise.reject(new Error('síť')));
    const duty = new ServiceDuty(ctx, { ...deps, sites });
    duty.register(host);
    duty.update(0.1);
    await new Promise(resolve => setTimeout(resolve, 0));
    vi.setSystemTime(Date.now() + 120_000);
    duty.update(0.1);
    duty.phoneSection();
    duty.update(0.1);
    expect(sites).toHaveBeenCalledTimes(2);
    finish({ version: 1, sites: [station] });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(duty.phoneSection()).toContain('start:fire');
    expect(sites).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('zrušený výjezd službu ukončí, vlastní úkol ne; mzda se zastaví, i když vůz ještě nejde vrátit', async () => {
    const { duty, host, run, earn } = await setup();
    duty.start(station);
    run(60);
    duty.callFinished('fire', 'cancelled', true);
    run(1);
    expect(duty.active).toBe(true);
    host.end.mockReturnValue(false);
    duty.callFinished('fire', 'cancelled', false);
    run(30);
    expect(duty.state!.paid).toBe(61);
    expect(host.end.mock.calls.length).toBeGreaterThan(2);
    host.end.mockReturnValue(true);
    run(10);
    expect(earn).toHaveBeenCalledTimes(1);
  });

  it('po načtení nabídne pokračování, nebo výplatu bez nového vozu', async () => {
    const first = await setup();
    first.duty.start(station);
    first.run(3600);
    const jobs = sanitizeJobs(JSON.parse(JSON.stringify({ version: 1, ...first.duty.saveJob() })));
    const back = await setup(jobs);
    back.run(100);
    expect(back.duty.active).toBe(false);
    expect(back.duty.phoneSection()).toContain('data-v="resume"');
    expect(back.notify).toHaveBeenCalledTimes(1);
    expect(back.duty.resume()).toBe(true);
    back.run(60);
    expect(back.duty.state!.paid).toBe(3660);
    const paid = await setup(jobs);
    paid.duty.finish();
    expect(paid.earn.mock.calls[0][0]).toBe(339);
    expect(paid.host.begin).not.toHaveBeenCalled();
  });

  it('drží výlučnost práce, vlastní složku pustí a výplatu zapíše do kariéry', async () => {
    const { duty, ctx, host } = await setup();
    const jobs = new RoadMissions(ctx, { onImpact: [], onEnter: [], onExit: [] } as unknown as VehicleManager, {} as Maps, () => false, () => false);
    jobs.registerDuty(duty);
    expect(jobs.busy()).toBe(false);
    duty.start(station);
    expect(jobs.busy()).toBe(true);
    expect(jobs.busy({ kind: 'fire' })).toBe(false);
    expect(jobs.refuseSecond({ kind: 'police' })).toBe(true);
    // převoz po pádu: čekání na stanici ho nezdrží, výjezd ano
    expect(duty.idle).toBe(true);
    expect(jobs.busy(undefined, duty)).toBe(false);
    host.onCall = true;
    expect(duty.idle).toBe(false);
    expect(jobs.panel()).toContain('Hasič ve službě');
    jobs.addPay('fire', 500);
    expect(jobs.ratings.fire).toMatchObject({ completed: 0, pay: 500 });
    expect(jobs.saveJobs({ deliveries: 0, earned: 0, ratingSum: 0, last: null }).duty).toMatchObject({ kind: 'fire' });
  });
});
