import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyDriverPoints } from '../../src/roads/driverPoints';
import { emptyMilestones } from '../../src/activities/milestoneLogic';
import { checkSlot } from '../../src/save/saveGuard';
import { loadSave, sanitizeSave, SAVE_VERSION, writeSave, type SaveDefaults } from '../../src/save/Save';

const DEF: SaveDefaults = { pos: [-10, 5], heading: 1.5, money: 1500 };
const KEY = 'prague-life-save', OLD_COURIER = 'prague-life-courier';
const values = new Map<string, string>();
const getItem = (key: string) => values.get(key) ?? null;

beforeEach(() => {
  values.clear();
  vi.stubGlobal('localStorage', {
    getItem, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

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
const versions: [number, Record<string, unknown>][] = [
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

describe('saveResilience: migrace všech starých verzí přes loadSave', () => {
  it.each(versions)('verze %i se načte bez poškození, zachová data a po uložení přejde na aktuální verzi', (version, body) => {
    const raw = JSON.stringify({ v: version, ...body });
    values.set(KEY, raw);
    if (version === 1) values.set(OLD_COURIER, JSON.stringify(courier));

    const save = loadSave(DEF);
    expect(save).not.toBeNull();
    expect(checkSlot().problem).toBeUndefined();
    // Načtení staré verze nesmí samo přepsat uložený obsah; migrace proběhne až při zápisu.
    expect(values.get(KEY)).toBe(raw);

    const s = save!;
    expect(s.v).toBe(SAVE_VERSION);
    expect(s).toMatchObject({
      pos: core.pos, heading: core.heading, money: core.money, photos: core.photos,
      time: core.time, tickets: [ticket],
    });
    expect(s.lucky).toBe(version >= 2);
    expect(s.height).toBe(version >= 2 ? 7 : undefined);
    expect(s.jobs.stats.courier).toEqual(courier);
    expect(s.jobs.stats.taxi).toEqual(version >= 5 ? jobs.stats.taxi : { completed: 0, earned: 0, lastStars: 0 });
    expect(s.jobs.interrupted).toEqual(version >= 5 ? jobs.interrupted : null);
    expect(s.skills).toEqual(version >= 3 ? skills : { fitness: 0, strength: 0, boxing: 0 });
    expect(s.energy).toEqual(version >= 4 ? energy : { level: 100, at: 0, rest: 'awake' });
    expect(s.skydive).toEqual(version >= 6 ? skydive : { tandemDone: false, best: null });
    expect(s.purchases).toEqual(version >= 7 ? purchases : { euroCents: 0, museumPass: null });
    expect(s.trafficFineWarningUsed).toBe(version === 8 || version === 9);
    expect(s.driverPoints).toEqual(version === 9 ? driverPoints : emptyDriverPoints());

    expect(writeSave(s)).toBe(true);
    const written = JSON.parse(values.get(KEY)!);
    expect(written.v).toBe(SAVE_VERSION);
    expect(written).not.toHaveProperty('ticket');
    expect(written).not.toHaveProperty('courier');
    expect(values.has(OLD_COURIER)).toBe(false);

    const reloaded = loadSave(DEF)!;
    expect(reloaded).toEqual(expect.objectContaining({
      v: SAVE_VERSION, pos: core.pos, money: core.money, tickets: [ticket],
      skills: s.skills, energy: s.energy, skydive: s.skydive, purchases: s.purchases,
      driverPoints: s.driverPoints,
    }));
    expect(reloaded.jobs.stats.courier).toEqual(courier);
    expect(checkSlot().problem).toBeUndefined();
  });
});

const hostile: unknown[] = [null, undefined, true, 42, 'x', [], [1, { x: null }], {}, { bad: { nested: [null] } }];
const optionalFields = [
  'height', 'tunnel', 'ferry', 'energy', 'alcohol', 'caffeine', 'jobs', 'walkingShift', 'skills', 'skydive',
  'lucky', 'driverPoints', 'purchases', 'weather', 'attractions', 'faunaAtlas', 'look', 'trip', 'milestones',
  'ownCar', 'lodging', 'tow', 'auto', 'municipal', 'flat', 'fantaHall', 'sportRecords', 'balloon', 'wanted',
  'savedAt', 'ticket',
] as const;

function baseSave(): Record<string, unknown> {
  return {
    v: SAVE_VERSION, pos: [120, -340], heading: 0.4, money: 820, photos: ['tyn'], time: { day: 2, seconds: 54000 },
    energy: { level: 100, at: 0, rest: 'awake' }, skills: { fitness: 0, strength: 0, boxing: 0 },
    jobs: { version: 1, ratings: {}, stats: { courier: { deliveries: 0, ratingSum: 0, earned: 0, last: null }, taxi: { completed: 0, earned: 0, lastStars: 0 } }, interrupted: null },
    skydive: { tandemDone: false, best: null }, lucky: false, driverPoints: emptyDriverPoints(),
    tickets: [], purchases: { euroCents: 0, museumPass: null }, milestones: emptyMilestones(),
    savedAt: '2026-12-01T10:00:00.000Z',
  };
}

describe('saveResilience: poškozená volitelná pole', () => {
  it.each(optionalFields)('pole %s v jakékoli neplatné podobě neshodí sanitizaci ani jádro hry', field => {
    for (const value of hostile) {
      const input = { ...baseSave(), [field]: value };
      let save = null as ReturnType<typeof sanitizeSave>;
      expect(() => { save = sanitizeSave(input, DEF); }, `${field}=${JSON.stringify(value)}`).not.toThrow();
      expect(save, `${field}=${JSON.stringify(value)}`).not.toBeNull();
      const s = save!;
      expect(s.v).toBe(SAVE_VERSION);
      expect(s.money).toBe(820);
      expect(s.pos).toEqual([120, -340]);
      expect(s.photos).toEqual(['tyn']);
      expect(s.time).toEqual({ day: 2, seconds: 54000 });
      expect(['awake', 'sleep', 'off']).toContain(s.energy.rest);
      expect(Number.isFinite(s.energy.level) && Number.isFinite(s.energy.at)).toBe(true);
      for (const k of ['fitness', 'strength', 'boxing'] as const) {
        expect(Number.isFinite(s.skills[k]) && s.skills[k] >= 0).toBe(true);
      }
      expect(s.jobs.version).toBe(1);
      expect(s.jobs.stats.courier).toMatchObject({ deliveries: 0, ratingSum: 0, earned: 0, last: null });
      expect(Array.isArray(s.tickets)).toBe(true);
      expect(s.purchases).toEqual({ euroCents: 0, museumPass: null });
      expect(Array.isArray(s.milestones!.shifts)).toBe(true);
      // Výsledek sanitizace musí být stabilní při dalším uložení a načtení.
      const again = sanitizeSave(JSON.parse(JSON.stringify(s)), DEF);
      expect(again, `${field}=${JSON.stringify(value)} round-trip`).toEqual(s);
    }
  });

  it('poškozené seznamy, čas a identita směn se nahradí výchozími hodnotami', () => {
    const s = sanitizeSave({
      ...baseSave(), photos: ['a', 3, null, 'b'], time: { day: -3, seconds: 'x' },
      tickets: [{ kind: 'week', until: 1 }, null, { kind: '30', until: 7 }], jobs: 'rozbité',
    }, DEF)!;
    expect(s.photos).toEqual(['a', 'b']);
    expect(s.time).toEqual({ day: 0, seconds: 43200 });
    expect(s.tickets).toEqual([{ kind: '30', until: 7 }]);
    expect(s.jobs).toEqual({
      version: 1, ratings: {}, stats: { taxi: { completed: 0, earned: 0, lastStars: 0 }, courier: { deliveries: 0, ratingSum: 0, earned: 0, last: null } },
      interrupted: null,
    });
  });
});

describe('saveResilience: loadSave, neplatné JSON tvary a ochrana slotu', () => {
  it.each([
    ['42', 'damaged'], ['true', 'damaged'], ['"text"', 'damaged'], ['{"v":-1}', 'damaged'],
    ['{"v":null}', 'damaged'], ['{"v":1e999}', 'damaged'], ['{"v":10.5}', 'damaged'],
    ['{"v":"9"}', 'damaged'], ['{"v":10}', 'newer'],
  ])('obsah %s skončí stavem %s, původní řetězec zůstane a zapisovat se nesmí', (raw, problem) => {
    values.set(KEY, raw);
    expect(loadSave(DEF)).toBeNull();
    expect(checkSlot()).toMatchObject({ raw, problem });
    const save = sanitizeSave(baseSave(), DEF)!;
    expect(writeSave(save)).toBe(false);
    expect(values.get(KEY)).toBe(raw);
  });

  it('poškozená volitelná pole při načtení neoznačí hru za poškozenou a další uložení projde', () => {
    const raw = JSON.stringify({
      ...baseSave(), v: 2, skills: 'rozbité', energy: [], weather: { seed: 'x' },
      wanted: { level: 'x' }, milestones: { version: 1, shifts: 'x' }, savedAt: 'včera', ticket,
    });
    values.set(KEY, raw);
    const save = loadSave(DEF)!;
    expect(save.money).toBe(820);
    expect(save.pos).toEqual([120, -340]);
    expect(save.skills).toEqual({ fitness: 0, strength: 0, boxing: 0 });
    expect(save.energy).toEqual({ level: 100, at: 0, rest: 'awake' });
    expect(save.tickets).toEqual([ticket]);
    expect(save.wanted).toBeUndefined();
    expect(save.weather).toBeUndefined();
    expect(save.savedAt).toBe('');
    expect(checkSlot().problem).toBeUndefined();
    expect(writeSave(save)).toBe(true);
    expect(JSON.parse(values.get(KEY)!).v).toBe(SAVE_VERSION);
  });

  it('neplatná poloha nebo chybějící peníze vrátí opravenou hru, ale slot zůstane chráněný jako damaged', () => {
    const rawPos = JSON.stringify({ ...baseSave(), pos: [999_999, 0] });
    values.set(KEY, rawPos);
    const fixedPos = loadSave(DEF)!;
    expect(fixedPos.pos).toEqual(DEF.pos);
    expect(checkSlot().problem).toBe('damaged');
    expect(writeSave(fixedPos)).toBe(false);
    expect(values.get(KEY)).toBe(rawPos);

    // Nový localStorage (nová karta) pro druhý případ, aby modulový slot nepatřil předchozímu načtení.
    vi.stubGlobal('localStorage', {
      getItem, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k),
    });
    const rawMoney = JSON.stringify({ ...baseSave(), money: 'hodně' });
    values.set(KEY, rawMoney);
    const fixedMoney = loadSave(DEF)!;
    expect(fixedMoney.money).toBe(DEF.money);
    expect(checkSlot().problem).toBe('damaged');
    expect(writeSave(fixedMoney)).toBe(false);
    expect(values.get(KEY)).toBe(rawMoney);
  });

  it('přeplněné úložiště nepoškodí starý save ani staré statistiky a po uvolnění zápis dokončí migraci', () => {
    const raw = JSON.stringify({ v: 1, ...core, ticket });
    values.set(KEY, raw);
    values.set(OLD_COURIER, JSON.stringify(courier));
    const save = loadSave(DEF)!;
    expect(save.jobs.stats.courier).toEqual(courier);

    const set = localStorage.setItem;
    let full = true;
    localStorage.setItem = (key: string, value: string) => {
      if (full) throw Object.assign(new Error('plno'), { name: 'QuotaExceededError' });
      set(key, value);
    };
    expect(writeSave(save)).toBe(false);
    expect(values.get(KEY)).toBe(raw);
    expect(values.get(OLD_COURIER)).toBe(JSON.stringify(courier));
    expect(loadSave(DEF)?.money).toBe(820);

    full = false;
    expect(writeSave(save)).toBe(true);
    expect(values.has(OLD_COURIER)).toBe(false);
    const reloaded = loadSave(DEF)!;
    expect(reloaded.v).toBe(SAVE_VERSION);
    expect(reloaded.tickets).toEqual([ticket]);
    expect(reloaded.jobs.stats.courier).toEqual(courier);
  });
});
