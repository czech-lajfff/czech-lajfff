import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarDay } from '../../src/activities/lodgingLogic';
import { FLATS } from '../../src/activities/flatLogic';
import { pragueInstant } from '../../src/auto/autoClock';
import { AutoWatch, type WatchDeps } from '../../src/auto/AutoWatch';
import type { AutoSaveState } from '../../src/auto/autoSave';
import { returnFromAbsence, type AutoWorld } from '../../src/auto/autoReturn';
import { SAVE_VERSION, sanitizeSave, type SaveData } from '../../src/save/Save';

/** přepínač: výpočet ohlásí, že neumí naplánovat další blok */
const blocked = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/auto/autoDay', async (load) => {
  const real = await load<typeof import('../../src/auto/autoDay')>();
  return { ...real, runAuto: (...args: Parameters<typeof real.runAuto>) => blocked.on ? { checkpoint: args[0].checkpoint, day: args[0].day, plan: null, entries: [], limited: true } : real.runAuto(...args) };
});

const monday = calendarDay(2027, 4, 12), at = (day: number, h: number) => pragueInstant(day, h * 3600), flat = FLATS[0];
const straight = (x: number, z: number, tx: number, tz: number) => ({ length: Math.hypot(tx - x, tz - z), points: [x, z, tx, tz] });
const world = { graph: { routeXZ: straight }, transit: { routes: [] },
  food: { cafe: [[1, flat.x + 300, flat.z]], restaurant: [[2, flat.x, flat.z + 350]], pub: [], fast_food: [] } } as unknown as AutoWorld;
const auto: AutoSaveState = { version: 1, enabled: true, prefs: { nature: 'relaxed', dailyCents: 60_000, renew: false }, cursorMs: at(monday, 6), seed: 11, decision: 0,
  spentCents: 0, usedOpportunityIds: [], active: null, diary: [] };
const make = (o: Record<string, unknown> = {}): SaveData => sanitizeSave({ v: SAVE_VERSION, pos: [flat.x, flat.z], heading: 0, money: 9000,
  energy: { level: 90, at: at(monday, 6), rest: 'awake' }, time: { day: monday, seconds: 6 * 3600 }, savedAt: new Date(at(monday, 6)).toISOString(),
  flat: { id: flat.id, tenure: 'owned', month: 2027 * 12, day: 1, inside: true }, auto, ...o }, { pos: [0, 0], heading: 0, money: 0 })!;

/** Tělo se pohybuje jen podle vedení, stejně jako hráčova postava. */
function stage(save: SaveData) {
  let home = true, visible = true, pressed = '', far = 0;
  const player = { pos: { x: flat.x, y: 0, z: flat.z }, heading: 0, speed: 0, mode: 'foot', swimming: false, godMode: false, lead: null as { yaw: number; pace: number } | null, setVisible: (v: boolean) => { visible = v; } };
  const economy = { money: save.money, tickets: [], earn: (n: number) => { economy.money += n; }, spend: (n: number) => { economy.money -= n; return true; } };
  const ctx = { player, economy, time: { live: true }, get outdoors() { return !home; }, get canTravel() { return !home; }, hud: { notify: vi.fn() },
    input: { pilot: false, pressed: (code: string) => code === pressed }, rig: { setMode: vi.fn(), follow: false }, fade: vi.fn(async () => { far++; }) };
  const onStop = vi.fn(), life = { employment: save.jobs.employment, flat: save.flat };
  let stay: unknown = save.lodging;
  const lodging = { serialize: () => stay, load: (raw: unknown) => { stay = raw; } };
  const watch = new AutoWatch({ ctx: ctx as unknown as WatchDeps['ctx'], transit: { riding: null } as unknown as WatchDeps['transit'], snapshot: () => save, world: async () => world,
    prefs: () => save.auto!.prefs!, busy: () => false, atHome: () => home, enterHome: () => { home = true; }, leaveRoom: async () => { home = false; }, lodging, person: () => life, onStop });
  Object.assign(watch, { strip: () => {} }); // bez DOM
  const step = async (seconds: number) => {
    vi.setSystemTime(Date.now() + seconds * 1000);
    watch.update(seconds);
    const { lead, pos } = player;
    if (lead && !home) { player.speed = lead.pace; pos.x += Math.sin(lead.yaw) * lead.pace * seconds; pos.z += Math.cos(lead.yaw) * lead.pace * seconds; }
    if (!(Date.now() % 60_000)) await Promise.resolve();
  };
  return { watch, step, life, stay: () => stay, player, economy, ctx, onStop, press: (code: string) => { pressed = code; }, state: () => ({ home, visible, far }) };
}

describe('sledování naživo', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('za stejný čas skončí se stejnými penězi, energií a místem jako dopočet a tělo stačí plánu', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 6));
    const save = make(), s = stage(save), end = at(monday, 14);
    expect(await s.watch.begin()).toBe(true);
    while (Date.now() < end) { await s.step(1); await Promise.resolve(); }
    const live = s.watch.settle({ ...save, money: s.economy.money }), back = (await returnFromAbsence(save, end, world))!;
    expect(live.money).toBe(back.save.money);
    expect(live.money).toBeLessThan(9000);
    expect(live.energy.level).toBeCloseTo(back.save.energy.level, 6);
    expect(live.pos).toEqual(back.save.pos);
    expect({ ...live.auto?.day }).toEqual({ ...back.save.auto?.day });
    // chůze po obrazovce nikdy nepotřebovala přesun za plánem
    expect(s.state().far).toBe(0);
    s.watch.stop();
    expect(s.onStop.mock.calls[0][0].events.length).toBeGreaterThan(3);
    expect(s.onStop.mock.calls[0][0].spentCents).toBe(Math.round((9000 - s.economy.money) * 100));
  });

  it('jedna klávesa kdykoli vrátí řízení a uvolní vstup', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 6));
    const s = stage(make());
    await s.watch.begin();
    expect(s.ctx.input.pilot).toBe(true);
    for (let i = 0; i < 30; i++) await s.step(1);
    s.press('Enter');
    await s.step(1);
    expect(s.watch.active).toBe(false);
    expect(s.ctx.input.pilot).toBe(false);
    expect(s.player.lead).toBeNull();
    expect(s.state().visible).toBe(true);
    // krátké sledování deník neplní
    expect(s.onStop).toHaveBeenCalledWith(undefined, expect.objectContaining({ day: expect.anything() }));
  });

  it('přerušený nocleh se podruhé neplatí při převzetí, průběžném uložení ani návratu', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const evening = at(monday, 20), stay = { v: 2, id: 84, kind: 'guest_house', day: monday, nights: 1, paid: true, inside: true, entrance: { x: flat.x, z: flat.z } };
    const renew = { ...auto, cursorMs: evening, prefs: { ...auto.prefs!, renew: true } };
    const save = make({ flat: undefined, lodging: stay, auto: renew, money: 20_000, energy: { level: 60, at: evening, rest: 'awake' } });
    vi.setSystemTime(evening);
    const s = stage(save);
    await s.watch.begin();
    await s.step(300);
    const paid = s.economy.money;
    expect(paid).toBeLessThan(19_000);
    // průběžné uložení uprostřed desetiminutového placení, pak zavřená karta
    const kept = s.watch.settle({ ...save, money: paid, lodging: s.stay() });
    expect(kept.lodging).toMatchObject({ day: monday, nights: 2 });
    const back = (await returnFromAbsence(kept, evening + 3_600_000, world))!;
    expect(back.save.money).toBeGreaterThan(paid - 1000);
    // převzetí a nové sledování
    s.watch.stop();
    expect(s.stay()).toMatchObject({ day: monday, nights: 2 });
    const again = stage({ ...kept, money: s.economy.money, lodging: s.stay() });
    await again.watch.begin();
    await again.step(300);
    expect(again.economy.money).toBeGreaterThan(paid - 1000);
    // návrat, který padne do placení
    const cut = (await returnFromAbsence(save, evening + 300_000, world))!;
    expect(cut.save.lodging).toMatchObject({ day: monday, nights: 2 });
    expect((await returnFromAbsence(cut.save, evening + 600_000, world))!.save.money).toBeGreaterThan(cut.save.money - 1000);
  });

  it('když plán uvázne, sledování skončí a vstup se uvolní', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 6));
    const s = stage(make());
    await s.watch.begin();
    blocked.on = true;
    try { await s.step(5); } finally { blocked.on = false; }
    expect(s.watch.active).toBe(false);
    expect(s.ctx.input.pilot).toBe(false);
    expect(s.player.lead).toBeNull();
  });

  it('výpověď během směny vyplatí odpracovanou část a směna skončí', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 3));
    const save = make({ energy: { level: 90, at: at(monday, 3), rest: 'awake' }, auto: { ...auto, cursorMs: at(monday, 3) } });
    save.jobs.employment = { kind: 'bus', since: at(monday - 1, 0), place: { x: flat.x + 900, z: flat.z } };
    const s = stage(save);
    await s.watch.begin();
    vi.setSystemTime(at(monday, 8));
    s.watch.update(1);
    const before = s.economy.money;
    s.life.employment = undefined;
    vi.setSystemTime(at(monday, 8) + 2000);
    s.watch.update(1);
    expect(s.economy.money).toBeGreaterThan(before);
    vi.setSystemTime(at(monday, 16));
    s.watch.update(1);
    s.watch.stop();
    expect(s.onStop.mock.calls[0][0].workMs).toBeLessThan(2.1 * 3_600_000);
  });

  it('stržený nájem rozdělanou činnost nepřeruší, změna bydlení ano', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 6));
    const save = make({ money: 90_000, flat: { id: flat.id, tenure: 'rent', month: 2027 * 12 + 3, day: 1, inside: true } }), s = stage(save);
    await s.watch.begin();
    const plan = () => (s.watch as unknown as { start: { run: { plan: { opportunity: { availableFromMs: number } } } } }).start.run.plan;
    for (let i = 0; i < 20; i++) await s.step(1);
    const running = plan();
    expect(running).toBeTruthy();
    s.life.flat = { ...save.flat!, month: save.flat!.month + 1 };
    await s.step(1);
    expect(plan().opportunity.availableFromMs).toBe(running.opportunity.availableFromMs);
    s.life.flat = { ...save.flat!, tenure: 'owned' };
    await s.step(1);
    expect(plan().opportunity.availableFromMs).toBeGreaterThan(running.opportunity.availableFromMs);
  });

  it('chyba na začátku se ohlásí a vstup zůstane volný', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(monday, 6));
    const s = stage(make()), log = vi.spyOn(console, 'error').mockImplementation(() => {});
    s.ctx.rig.setMode.mockImplementationOnce(() => { throw new Error('kamera'); });
    expect(await s.watch.begin()).toBe(false);
    expect(s.watch.active).toBe(false);
    expect(s.ctx.input.pilot).toBe(false);
    expect(s.ctx.hud.notify).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it('bez souhlasu s uložením nebo při rozdělané činnosti se nespustí', async () => {
    const s = stage({ ...make(), walkingShift: {} });
    expect(await s.watch.begin()).toBe(false);
    expect(s.ctx.input.pilot).toBe(false);
  });
});
