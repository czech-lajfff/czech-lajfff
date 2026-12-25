import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveData, SaveDefaults } from '../../src/save/Save';

// Staré Sporty se ukládaly do společného klíče Real life bez pole mode. Rozlišit je podle
// uložených polí nejde (viz docs/audit/sporty-prevod-1126.md), proto se nemigrují a tento
// test hlídá, že se žádný starý ani jiný obsah při práci se sloty neztratí.

const DEF: SaveDefaults = { pos: [-10, 5], heading: 1.5, money: 1500 };
const LEGACY = 'prague-life-save';
const SPORTS = 'prague-life-sports-save';
const COURIER = 'prague-life-courier';
const values = new Map<string, string>();

type Store = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
let store: Store;

beforeEach(() => {
  values.clear();
  store = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
  vi.stubGlobal('localStorage', store);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** Simuluje kartu prohlížeče: každá karta má vlastní modulovou instanci a společný localStorage. */
async function openTab(search: string) {
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const save = await import('../../src/save/Save');
  const guard = await import('../../src/save/saveGuard');
  return { save, guard };
}

type WriteData = Omit<SaveData, 'v' | 'savedAt'>;
const withoutMeta = (save: SaveData): WriteData => {
  const { v: _v, savedAt: _savedAt, ...rest } = save;
  return rest;
};
const payload = (money: number, extra: Record<string, unknown> = {}) => ({
  v: 9, pos: [120, -340], heading: 0.4, money, photos: ['tyn'], time: { day: 2, seconds: 54000 }, ...extra,
});
const raw = (money: number, extra: Record<string, unknown> = {}) => JSON.stringify(payload(money, extra));
const parsed = (key: string) => JSON.parse(values.get(key)!);

const ticket = { kind: '90', until: 5000 };
const courier = { deliveries: 2, ratingSum: 9, earned: 80, last: { stars: 4, reward: 20 } };
const jobs = {
  version: 1, ratings: {},
  stats: { courier, taxi: { completed: 1, earned: 200, lastStars: 4 } },
  interrupted: { kind: 'courier', id: 'c-1', step: 1 },
};
const skills = { fitness: 5000, strength: 0, boxing: 0 };
const energy = { level: 80, at: 1_800_000_000_000, rest: 'awake' };
const skydive = { tandemDone: true, best: 5.7 };
const purchases = { euroCents: 1500, museumPass: null };
const driverPoints = { points: 2, lastOffenceAt: 1_700_000_000, banUntil: null };
const core = {
  pos: [120, -340], heading: 0.4, money: 820, photos: ['tyn', 'orloj'],
  time: { day: 30, seconds: 15 * 3600 }, savedAt: '2026-12-10T10:00:00.000Z',
};
const oldVersions: [number, Record<string, unknown>][] = [
  [1, { ...core, ticket }],
  [2, { ...core, ticket, lucky: true, height: 7, courier }],
  [3, { ...core, ticket, lucky: true, height: 7, courier, skills }],
  [4, { ...core, ticket, lucky: true, height: 7, courier, skills, energy }],
  [5, { ...core, ticket, lucky: true, height: 7, skills, energy, jobs }],
  [6, { ...core, ticket, lucky: true, height: 7, skills, energy, jobs, skydive }],
  [7, { ...core, tickets: [ticket], lucky: true, height: 7, skills, energy, jobs, skydive, purchases }],
  [8, { ...core, tickets: [ticket], lucky: true, height: 7, skills, energy, jobs, skydive, purchases, trafficFineWarningUsed: true }],
  [9, { ...core, tickets: [ticket], lucky: true, height: 7, skills, energy, jobs, skydive, purchases, trafficFineWarningUsed: true, driverPoints }],
];

const oldSportsSave = raw(4444, {
  skydive: { tandemDone: true, best: 5.7 },
  sportRecords: { routeTimes: { 'stvanice-swim': 91.2 }, disciplineScores: { basketball_1v1: 12 }, routeGhosts: {} },
  milestones: {
    version: 1, shifts: ['stall'], careers: ['taxi'], sports: ['skydive'],
    seasonMeters: { winter: 0, spring: 0, summer: 0, autumn: 0 }, nightMeters: 0,
    seasons: [], night: false, daily: null,
  },
});

describe('staré Sporty ve společném klíči se nemigrují', () => {
  it.each(oldVersions)('verze %i: Sporty ji nechají v prague-life-save beze změny a Real life ji načte', async (version, body) => {
    const legacyRaw = JSON.stringify({ v: version, ...body });
    values.set(LEGACY, legacyRaw);
    if (version === 1) values.set(COURIER, JSON.stringify(courier));

    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    expect(sports.guard.checkSlot()).toMatchObject({ raw: null });
    const sportsSave = sports.save.sanitizeSave(payload(4321), DEF)!;
    expect(sports.save.writeSave(withoutMeta(sportsSave))).toBe(true);
    expect(parsed(SPORTS)).toMatchObject({ mode: 'sports', money: 4321 });
    expect(values.get(LEGACY)).toBe(legacyRaw);
    if (version === 1) expect(values.get(COURIER)).toBe(JSON.stringify(courier));

    const real = await openTab('');
    const loaded = real.save.loadSave(DEF);
    expect(loaded).not.toBeNull();
    expect(loaded).toMatchObject({ v: 9, money: 820, pos: core.pos });
    expect(values.get(LEGACY)).toBe(legacyRaw);
    if (version === 1) expect(values.get(COURIER)).toBe(JSON.stringify(courier));
  });

  it('stará sportovní pole v legacy slotu nespustí přenos a zůstanou dostupná v Real life', async () => {
    values.set(LEGACY, oldSportsSave);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    expect(sports.guard.checkSlot()).toMatchObject({ raw: null });
    expect(sports.guard.checkSlot().problem).toBeUndefined();
    expect(values.get(SPORTS)).toBeUndefined();
    expect(values.get(LEGACY)).toBe(oldSportsSave);

    const sportsSave = sports.save.sanitizeSave(payload(2222), DEF)!;
    expect(sports.save.writeSave(withoutMeta(sportsSave))).toBe(true);
    const sportsRaw = values.get(SPORTS)!;
    expect(JSON.parse(sportsRaw)).toMatchObject({ mode: 'sports', money: 2222 });
    expect(values.get(LEGACY)).toBe(oldSportsSave);

    const real = await openTab('');
    const loaded = real.save.loadSave(DEF)!;
    expect(loaded.money).toBe(4444);
    expect(loaded.skydive).toEqual({ tandemDone: true, best: 5.7 });
    expect(loaded.sportRecords).toEqual({
      routeTimes: { 'stvanice-swim': 91.2 }, disciplineScores: { basketball_1v1: 12 }, routeGhosts: {},
    });
    expect(loaded.milestones).toMatchObject({ careers: ['taxi'], shifts: ['stall'], sports: ['skydive'] });
    expect(values.get(LEGACY)).toBe(oldSportsSave);
    expect(values.get(SPORTS)).toBe(sportsRaw);
  });

  it('poškozený legacy slot se nepřenese a zůstane poškozený; Sporty uloží jen do svého slotu', async () => {
    const damaged = '{"v":9,"pos":[120,-340],"money":';
    values.set(LEGACY, damaged);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    expect(sports.guard.checkSlot()).toMatchObject({ raw: null });
    expect(sports.guard.checkSlot().problem).toBeUndefined();
    expect(sports.save.writeSave(withoutMeta(sports.save.sanitizeSave(payload(2222), DEF)!))).toBe(true);
    expect(values.get(LEGACY)).toBe(damaged);

    const real = await openTab('');
    expect(real.save.loadSave(DEF)).toBeNull();
    expect(real.guard.checkSlot()).toMatchObject({ raw: damaged, problem: 'damaged' });
    expect(real.save.writeSave(withoutMeta(real.save.sanitizeSave(payload(3333), DEF)!))).toBe(false);
    expect(real.guard.clearSave()).toBe(false);
    expect(values.get(LEGACY)).toBe(damaged);
  });

  it('poškozený cílový sportovní slot se nepřepíše, legacy zůstane bez změny', async () => {
    const damagedSports = '{"v":9,"mode":"sports","pos":';
    values.set(LEGACY, oldSportsSave);
    values.set(SPORTS, damagedSports);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    expect(sports.guard.checkSlot()).toMatchObject({ raw: damagedSports, problem: 'damaged' });
    expect(sports.save.writeSave(withoutMeta(sports.save.sanitizeSave(payload(2222), DEF)!))).toBe(false);
    expect(values.get(SPORTS)).toBe(damagedSports);
    expect(values.get(LEGACY)).toBe(oldSportsSave);

    const real = await openTab('');
    expect(real.save.loadSave(DEF)?.money).toBe(4444);
    expect(values.get(SPORTS)).toBe(damagedSports);
    expect(values.get(LEGACY)).toBe(oldSportsSave);
  });

  it('obsazený cílový sportovní slot zůstane originálem a staré Sporty se do něj nezapíšou', async () => {
    const target = raw(2222, { mode: 'sports' });
    values.set(LEGACY, oldSportsSave);
    values.set(SPORTS, target);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)?.money).toBe(2222);
    expect(values.get(LEGACY)).toBe(oldSportsSave);
    expect(values.get(SPORTS)).toBe(target);

    const changed = sports.save.sanitizeSave(payload(2221, { mode: 'sports' }), DEF)!;
    expect(sports.save.writeSave(withoutMeta(changed))).toBe(true);
    expect(parsed(SPORTS)).toMatchObject({ mode: 'sports', money: 2221 });
    expect(values.get(LEGACY)).toBe(oldSportsSave);
  });

  it('plné úložiště nepoškodí staré Sporty ani cílový slot a po uvolnění zápis projde', async () => {
    values.set(LEGACY, oldSportsSave);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    const sportsSave = sports.save.sanitizeSave(payload(2222), DEF)!;
    const setItem = store.setItem;
    store.setItem = () => { throw Object.assign(new Error('plno'), { name: 'QuotaExceededError' }); };
    expect(sports.save.writeSave(withoutMeta(sportsSave))).toBe(false);
    expect(values.get(LEGACY)).toBe(oldSportsSave);
    expect(values.get(SPORTS)).toBeUndefined();
    store.setItem = setItem;

    expect(sports.save.writeSave(withoutMeta(sportsSave))).toBe(true);
    expect(values.get(LEGACY)).toBe(oldSportsSave);
    expect(parsed(SPORTS)).toMatchObject({ mode: 'sports', money: 2222 });

    // Stejná ochrana při plném úložišti v Real life: legacy obsah zůstane bajtově stejný.
    const real = await openTab('');
    expect(real.save.loadSave(DEF)?.money).toBe(4444);
    const realSave = real.save.sanitizeSave(payload(5555), DEF)!;
    store.setItem = () => { throw new Error('plno'); };
    expect(real.save.writeSave(withoutMeta(realSave))).toBe(false);
    store.setItem = setItem;
    expect(values.get(LEGACY)).toBe(oldSportsSave);
    expect(parsed(SPORTS)).toMatchObject({ money: 2222 });
  });

  it('dvě karty různých režimů se navzájem nepřepíšou a migrace nevznikne ani v jedné', async () => {
    values.set(LEGACY, oldSportsSave);
    const sports = await openTab('?mode=sports');
    expect(sports.save.loadSave(DEF)).toBeNull();
    const real = await openTab('');
    expect(real.save.loadSave(DEF)?.money).toBe(4444);

    expect(real.save.writeSave(withoutMeta(real.save.sanitizeSave(payload(4445), DEF)!))).toBe(true);
    expect(sports.save.writeSave(withoutMeta(sports.save.sanitizeSave(payload(2222), DEF)!))).toBe(true);

    expect(parsed(LEGACY)).toMatchObject({ money: 4445 });
    expect(parsed(LEGACY).mode).toBeUndefined();
    expect(parsed(SPORTS)).toMatchObject({ mode: 'sports', money: 2222 });
    expect(sports.save.loadSave(DEF)?.money).toBe(2222);
    expect(real.save.loadSave(DEF)?.money).toBe(4445);
  });

  it('dvě karty Sportů: starší karta nepřepíše novější uložení, legacy zůstane beze změny', async () => {
    const target = raw(2222, { mode: 'sports' });
    values.set(LEGACY, oldSportsSave);
    values.set(SPORTS, target);
    const tabA = await openTab('?mode=sports');
    const tabB = await openTab('?mode=sports');
    expect(tabA.save.loadSave(DEF)?.money).toBe(2222);
    expect(tabB.save.loadSave(DEF)?.money).toBe(2222);

    expect(tabA.save.writeSave(withoutMeta(tabA.save.sanitizeSave(payload(3333, { mode: 'sports' }), DEF)!))).toBe(true);
    expect(tabB.guard.checkSlot()).toMatchObject({ problem: 'changed' });
    expect(tabB.save.writeSave(withoutMeta(tabB.save.sanitizeSave(payload(1111, { mode: 'sports' }), DEF)!))).toBe(false);
    expect(parsed(SPORTS)).toMatchObject({ mode: 'sports', money: 3333 });
    expect(values.get(LEGACY)).toBe(oldSportsSave);
  });
});
