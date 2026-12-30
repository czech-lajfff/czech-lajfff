import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Attractions } from '../../src/attractions/Attractions';
import { COLORS, LennonWall, MAX_POINTS, TOOLS, type LennonSave } from '../../src/attractions/Lennon';
import { monthsDue, readFlat, type FlatSave } from '../../src/activities/flatLogic';
import { loadedSpot } from '../../src/interiors/interiorExit';
import { addCalendarYears, emptyDriverPoints, sanitizeDriverPoints } from '../../src/roads/driverPoints';
import { loadSave, sanitizeSave, SAVE_VERSION, writeSave, type SaveDefaults } from '../../src/save/Save';
import { checkSlot, restorePart } from '../../src/save/saveGuard';
import { TaxiJob } from '../../src/activities/TaxiJob';
import { RoadMissions } from '../../src/missions/RoadMissions';
import { VehicleManager } from '../../src/vehicles/Vehicles';

const DEF: SaveDefaults = { pos: [0, 0], heading: 0, money: 500 };
const KEY = 'prague-life-save';
const store = new Map<string, string>();

const freshStorage = () => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
};

beforeEach(() => freshStorage());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const baseSave = () => ({
  v: SAVE_VERSION,
  pos: [120, -340],
  heading: 0.4,
  money: 820,
  photos: ['tyn'],
  time: { day: 30, seconds: 15 * 3600 },
  savedAt: '2026-12-10T10:00:00.000Z',
});

function makeLennon() {
  const wall = Object.create(LennonWall.prototype) as LennonWall;
  Object.assign(wall, {
    strokes: [] as LennonSave['s'],
    redraw: vi.fn(),
  });
  return wall;
}

describe('postup-odolnost', () => {
  it('společná pojistka restorePart vynechá vadnou část, ochrání originál a neprozradí obsah postupu', () => {
    const raw = JSON.stringify({ ...baseSave(), secret: 'tajny-obsah' });
    store.set(KEY, raw);
    expect(loadSave(DEF)).not.toBeNull();
    expect(checkSlot().problem).toBeUndefined();

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reports: string[] = [];
    expect(restorePart('okPart', () => 42, (m) => reports.push(m))).toBe(42);
    const fakeError = new Error('tajny-obsah-ze-save');
    fakeError.name = 'tajny-nazev';
    const failed = restorePart('testPart', () => { throw fakeError; }, (m) => reports.push(m));
    expect(failed).toBeUndefined();
    const nullErr = restorePart('nullPart', () => { throw Object.create(null); }, (m) => reports.push(m));
    expect(nullErr).toBeUndefined();
    const typeErr = restorePart('typePart', () => { throw new TypeError('tajny-typ'); });
    expect(typeErr).toBeUndefined();
    expect(checkSlot().problem).toBe('damaged');
    expect(writeSave(sanitizeSave(baseSave(), DEF)!)).toBe(false);
    expect(store.get(KEY)).toBe(raw);
    expect(reports).toEqual(['obnova testPart: neznámá chyba', 'obnova nullPart: neznámá chyba']);
    expect(errSpy).toHaveBeenCalledWith('obnova typePart: TypeError');
    const allLogged = [...reports, ...errSpy.mock.calls.flat().map(String)].join(' ');
    expect(allLogged).not.toContain('tajny-obsah');
    expect(allLogged).not.toContain('tajny-nazev');
    expect(allLogged).not.toContain('tajny-typ');
  });

  it('RoadMissions.loadResumable izoluje výjimku jednoho loadJob a načte ostatní mise', () => {
    const raw = JSON.stringify(baseSave());
    store.set(KEY, raw);
    expect(loadSave(DEF)).not.toBeNull();

    const first = vi.fn(() => { throw new TypeError('citlivy-udaj-mise'); });
    const second = vi.fn();
    const reports: string[] = [];
    const missions = Object.assign(Object.create(RoadMissions.prototype), {
      resumable: [{ loadJob: first }, { loadJob: second }],
    }) as RoadMissions;

    missions.loadResumable(undefined, (m) => reports.push(m));
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(checkSlot().problem).toBe('damaged');
    expect(reports).toEqual(['obnova missions.0: TypeError']);
    expect(reports[0]).not.toContain('citlivy-udaj-mise');
  });

  it('výjimka v custody nezabrání obnově arrestPatrol a naopak', () => {
    const custodyBad = vi.fn(() => { throw new RangeError('tajny-custody'); });
    const patrolOk = vi.fn();
    const reports: string[] = [];
    restorePart('custody', custodyBad, (m) => reports.push(m));
    restorePart('arrestPatrol', patrolOk, (m) => reports.push(m));
    expect(custodyBad).toHaveBeenCalledTimes(1);
    expect(patrolOk).toHaveBeenCalledTimes(1);

    const custodyOk = vi.fn();
    const patrolBad = vi.fn(() => { throw new SyntaxError('tajny-patrol'); });
    restorePart('custody', custodyOk, (m) => reports.push(m));
    restorePart('arrestPatrol', patrolBad, (m) => reports.push(m));
    expect(custodyOk).toHaveBeenCalledTimes(1);
    expect(patrolBad).toHaveBeenCalledTimes(1);
    expect(reports).toEqual(['obnova custody: RangeError', 'obnova arrestPatrol: SyntaxError']);
  });

  it('Attractions.load izoluje výjimku jedné atrakce, zachová ostatní a ověří raceBest', () => {
    const raw = JSON.stringify(baseSave());
    store.set(KEY, raw);
    expect(loadSave(DEF)).not.toBeNull();

    const tickets = new Map<string, number>();
    const zooLoad = vi.fn(() => { throw new Error('zoo-broken'); });
    const lennonLoad = vi.fn();
    const slalomLoad = vi.fn();
    const rink = { until: 0 };
    const letnaRink = { until: 0 };
    const race = { best: 99 as number | null };
    const reports: string[] = [];

    const attrs = Object.assign(Object.create(Attractions.prototype), {
      tickets,
      zoo: { load: zooLoad },
      lennon: { load: lennonLoad },
      rink,
      rinks: [rink, letnaRink],
      race,
      slalom: { load: slalomLoad },
    }) as Attractions;

    attrs.load({
      tickets: { zoo: 20261231, bad: NaN },
      zoo: { pass: ['lion'] },
      lennon: { s: [{ c: 0, t: 0, p: [1, 2] }] },
      rinkUntil: 123,
      letnaRinkUntil: 456,
      raceBest: -15,
      slalomBest: 42,
    }, (m) => reports.push(m));

    expect(zooLoad).toHaveBeenCalledTimes(1);
    expect(lennonLoad).toHaveBeenCalledTimes(1);
    expect(slalomLoad).toHaveBeenCalledWith(42, undefined);
    expect(tickets.get('zoo')).toBe(20261231);
    expect(tickets.has('bad')).toBe(false);
    expect(rink.until).toBe(123);
    expect(letnaRink.until).toBe(456);
    expect(race.best).toBeNull();
    expect(checkSlot().problem).toBe('damaged');
    expect(reports).toEqual(['obnova attractions.zoo: neznámá chyba']);

    for (const bad of [NaN, Infinity, -Infinity, 0, -3, '12', null, undefined]) {
      attrs.load({ raceBest: bad as number });
      expect(race.best).toBeNull();
    }
    attrs.load({ raceBest: 37.5 });
    expect(race.best).toBe(37.5);
  });

  it('LennonWall.load ověří c, t a konečné sudé body bez přetypování, přeskočí jen vadné tahy a dodrží MAX_POINTS', () => {
    const wall = makeLennon();
    expect(() => wall.load(null as unknown as LennonSave)).not.toThrow();

    const ok1 = { c: 1, t: 0, p: [10, 20, 30, 40] };
    const ok2 = { c: COLORS.length - 1, t: TOOLS.length - 1, p: [5, 6] };
    const big = { c: 0, t: 0, p: new Array(MAX_POINTS * 2).fill(1) };
    const tooBig = { c: 0, t: 0, p: new Array(MAX_POINTS * 2 + 2).fill(1) };

    wall.load({
      s: [
        ok1,
        { c: -1, t: 0, p: [1, 2] },
        { c: COLORS.length, t: 0, p: [1, 2] },
        { c: '1' as unknown as number, t: 0, p: [1, 2] },
        { c: 0, t: -1, p: [1, 2] },
        { c: 0, t: TOOLS.length, p: [1, 2] },
        { c: 0, t: 1.5, p: [1, 2] },
        { c: 0, t: 0, p: [] },
        { c: 0, t: 0, p: [1, 2, 3] },
        { c: 0, t: 0, p: [1, NaN] },
        { c: 0, t: 0, p: [1, Infinity] },
        { c: 0, t: 0, p: ['1' as unknown as number, 2] },
        tooBig,
        ok2,
      ],
    });
    expect(wall.strokes).toEqual([ok1, ok2]);

    wall.load({ s: [big, ok2] });
    expect(wall.strokes).toEqual([big]);
    expect(wall.points).toBe(MAX_POINTS);
  });

  it('readFlat a loadSave ochrání koupený byt bez data a označí neobnovitelný byt jako damaged', () => {
    const ownedNoDate = readFlat({ id: 'vinohrady', tenure: 'owned', inside: true });
    expect(ownedNoDate).toEqual({ id: 'vinohrady', tenure: 'owned', month: 1970 * 12, day: 1, inside: true });
    expect(monthsDue(ownedNoDate!, { y: 2026, m: 12, d: 29 })).toBe(0);

    const ownedValid: FlatSave = { id: 'zizkov', tenure: 'owned', month: 2026 * 12 + 11, day: 15, inside: false };
    expect(readFlat(ownedValid)).toEqual(ownedValid);

    expect(readFlat({ id: 'vinohrady', tenure: 'rent', inside: false })).toBeUndefined();

    const raw = JSON.stringify({ ...baseSave(), flat: { id: 'neexistuje', tenure: 'owned' } });
    store.set(KEY, raw);
    const loaded = loadSave(DEF);
    expect(loaded).not.toBeNull();
    expect(loaded!.flat).toBeUndefined();
    expect(checkSlot().problem).toBe('damaged');
    expect(writeSave(loaded!)).toBe(false);
    expect(store.get(KEY)).toBe(raw);
  });

  it('peníze mimo rozsah, kde +1 ještě změní hodnotu, se označí jako poškozené', () => {
    expect(sanitizeSave({ ...baseSave(), money: Number.MAX_SAFE_INTEGER }, DEF)?.money).toBe(Number.MAX_SAFE_INTEGER);
    expect(sanitizeSave({ ...baseSave(), money: -500 }, DEF)?.money).toBe(-500);

    for (const bad of [Number.MAX_SAFE_INTEGER + 1, 1e20, -1e20]) {
      freshStorage();
      const raw = JSON.stringify({ ...baseSave(), money: bad });
      store.set(KEY, raw);
      const loaded = loadSave(DEF)!;
      expect(loaded.money).toBe(DEF.money);
      expect(checkSlot().problem).toBe('damaged');
      expect(writeSave(loaded)).toBe(false);
      expect(store.get(KEY)).toBe(raw);
    }
  });

  it('driverPoints omezí neplatná a extrémní data i délku zákazu', () => {
    const now = Date.UTC(2026, 11, 29, 12) / 1000;
    expect(sanitizeDriverPoints({ points: 0, lastOffenceAt: null, banUntil: 1e15 })).toEqual(emptyDriverPoints());
    expect(sanitizeDriverPoints({ points: 12, lastOffenceAt: 1e15, banUntil: null })).toEqual(emptyDriverPoints());
    expect(sanitizeDriverPoints({ points: 0, lastOffenceAt: null, banUntil: Infinity })).toEqual(emptyDriverPoints());
    expect(sanitizeDriverPoints({ points: 0, lastOffenceAt: null, banUntil: addCalendarYears(now, 10) }, now))
      .toEqual({ points: 0, lastOffenceAt: null, banUntil: addCalendarYears(now, 1) });
    expect(sanitizeDriverPoints({ points: 4, lastOffenceAt: addCalendarYears(now, 10), banUntil: null }, now))
      .toEqual({ points: 4, lastOffenceAt: now, banUntil: null });
    expect(sanitizeDriverPoints({ points: 4, lastOffenceAt: now - 100, banUntil: null }, now))
      .toEqual({ points: 4, lastOffenceAt: now - 100, banUntil: null });
  });

  it('restoreBore vrátí false pro neexistující tunel, aby loadedSpot vyvedl hráče ze zdi', () => {
    const spawn = vi.fn();
    const vm = Object.assign(Object.create(VehicleManager.prototype), {
      bores: [],
      vehicles: [],
      ctx: { player: { spawn }, rig: { target: { copy: vi.fn() }, snap: vi.fn() } },
    }) as VehicleManager;

    expect(vm.restoreBore(999_999, undefined, 10, 20, 0)).toBe(false);
    expect(spawn).not.toHaveBeenCalled();

    // Uložená poloha uvnitř domu nad chybějícím tunelem: bez fallbacku by hráč uvízl na (10, 20).
    const collision = {
      groundAt: () => ({ y: 0, water: false, bridge: false, level: 0 }),
      inside: (x: number, z: number) => Math.hypot(x - 10, z - 20) < 2,
      resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }),
      blocksExit: () => false,
      freeSpot: () => ({ x: 14, z: 20 }),
    };
    const at = loadedSpot(collision, 10, 20, -12);
    expect(Math.hypot(at.x - 10, at.z - 20)).toBeGreaterThanOrEqual(2);

    // Chybějící tunel s rozjetou firemní jízdou taxi: s tunnel=true se nevytvoří nový vůz pod zemí.
    const addVehicle = vi.fn();
    const enter = vi.fn();
    const taxi = Object.assign(Object.create(TaxiJob.prototype), {
      customer: null,
      missions: { busy: () => false },
      ctx: { outdoors: true, world: { has: () => true } },
      duty: { real: false, shift: null, own: null },
      vm: { current: null, strandedCar: null, addVehicle, enter },
    }) as TaxiJob;
    const ride: Parameters<TaxiJob['restoreRide']>[0] = {
      kind: 'plain',
      pickup: { x: 10, z: 20 },
      stops: [{ x: 30, z: 40, name: 'Cíl' }],
      metres: 100,
      agreed: 100,
      transfer: false,
      vehicle: { own: false, x: 10, y: -12, z: 20, h: 0 },
      seeds: [1],
      loading: 0,
      step: 0,
      clock: 0,
      loss: { roughEvents: 0, impacts: 0, redLights: 0, vehicleDamage: 0, propertyDamage: 0 },
      meter: { metres: 0, wait: 0, charge: 60, rough: 0, crash: false },
    };
    expect(taxi.restoreRide(ride, true)).toBe(false);
    expect(addVehicle).not.toHaveBeenCalled();
    expect(enter).not.toHaveBeenCalled();
  });
});
