import { describe, expect, it } from 'vitest';
import { setLanguage, t } from '../../src/i18n';
import { saveChosenWaypoint, readChosenWaypoint, restoreChosenWaypoint } from '../../src/save/waypointSave';
import { Jobs } from '../../src/activities/jobs/Jobs';
import { JOBS } from '../../src/activities/jobs/shift';
import { Trip } from '../../src/activities/Trip';
import { LANDMARKS } from '../../src/data/landmarks';
import { entranceWaypoint } from '../../src/missions/entranceAccess';
import { MapServices } from '../../src/ui/mapServices';
import { loadGroceries } from '../../src/data/groceries';
import { loadServices } from '../../src/data/services';
import type { Waypoint } from '../../src/activities/Activities';
import { vi } from 'vitest';

vi.mock('../../src/data/services', () => ({ loadServices: vi.fn() }));
vi.mock('../../src/data/groceries', () => ({ groceries: () => new Map(), loadGroceries: vi.fn() }));

const inside = () => true;

describe('uložený cíl cesty', () => {
  it('značku směny, výletu ani bóje závodu neuloží', () => {
    const job: Waypoint = { x: 10, z: 4, label: 'Letáky', keep: true };
    const trip: Waypoint = { x: 20, z: 8, label: 'Orloj' };
    const buoy: Waypoint = { x: 30, z: 2, label: 'Bóje 1', keep: true, ownMission: true };
    expect(saveChosenWaypoint(job)).toBeUndefined();
    expect(saveChosenWaypoint(trip)).toBeUndefined();
    expect(saveChosenWaypoint(buoy)).toBeUndefined();
  });

  it('vlastní cíl uloží druh a po načtení přeloží popisek', () => {
    const point: Waypoint = { x: 12, z: -8, origin: 'player', pick: { kind: 'custom' }, get label() { return t('map.customTarget'); } };
    const saved = saveChosenWaypoint(point);
    expect(saved).toEqual({ kind: 'custom', id: '', x: 12, z: -8 });
    setLanguage('cs');
    const restored = restoreChosenWaypoint(saved!, () => null, () => null)!;
    expect(restored.label).toBe('Vlastní cíl');
    setLanguage('en');
    expect(restored.label).toBe('Custom destination');
    setLanguage('cs');
  });

  it('památka si po načtení nechá souřadnice klepnutí a přeloží název', () => {
    const landmark = LANDMARKS[0];
    const point: Waypoint = { x: 40, z: -12, origin: 'player', pick: { kind: 'landmark', id: landmark.id }, get label() { return landmark.name; } };
    const saved = saveChosenWaypoint(point)!;
    const restored = restoreChosenWaypoint(saved, () => null, () => null)!;
    expect(restored.x).toBe(40);
    expect(restored.z).toBe(-12);
    setLanguage('en');
    expect(restored.label).toBe(landmark.name);
    setLanguage('cs');
  });

  it('služba po startu platí s uloženým názvem, popisek se doplní po načtení', () => {
    const saved = { kind: 'service' as const, id: 'osm:1', x: 10, z: 0, name: 'Potraviny', walk: true as const };
    const pending = restoreChosenWaypoint(saved, () => null, () => null)!;
    expect(pending).toMatchObject({ x: 10, z: 0, walk: true });
    expect(pending.label).toBe('Potraviny');
    const live: Waypoint = { x: 10, z: 0, pick: { kind: 'service', id: 'osm:1' }, get label() { return t('map.groceries'); } };
    const filled = restoreChosenWaypoint(saved, id => id === 'osm:1' ? live : null, () => null)!;
    expect(filled.label).toBe('Potraviny');
  });

  it('zastávka bez id si nechá vlastní jméno', () => {
    const stop: Waypoint = { x: 5, z: 6, origin: 'player', pick: { kind: 'named' }, label: 'Staroměstská' };
    expect(saveChosenWaypoint(stop)).toEqual({ kind: 'named', id: '', x: 5, z: 6, name: 'Staroměstská' });
    const restored = restoreChosenWaypoint(saveChosenWaypoint(stop)!, () => null, () => null)!;
    expect(restored.label).toBe('Staroměstská');
    expect(restored.label).not.toBe(t('map.customTarget'));
  });

  it('vchod do Týna po uložení přeloží popisek i příjezd', () => {
    const door = entranceWaypoint('tyn')!;
    const point: Waypoint = {
      ...door, origin: 'player', pick: { kind: 'entrance', id: 'tyn' }, walk: true,
      get arrival() { return t('interior.church'); },
    };
    setLanguage('cs');
    const saved = saveChosenWaypoint(point)!;
    expect(saved).toMatchObject({ kind: 'entrance', id: 'tyn', walk: true, keep: true });
    const restored = restoreChosenWaypoint(saved, () => null, () => null)!;
    const czech = restored.label;
    expect(czech).toBe(door.label);
    expect(restored.arrival).toBe('Kostel');
    setLanguage('en');
    expect(restored.label).not.toBe(czech);
    expect(restored.arrival).toBe('Church');
    expect(restored.label).toContain('Týn');
    setLanguage('cs');
  });

  it('neznámý druh ani identifikátor cíl neobnoví', () => {
    expect(readChosenWaypoint({ kind: 'race', id: '1', x: 1, z: 1 }, inside)).toBeUndefined();
    expect(readChosenWaypoint({ kind: 'duty', id: 'neni', x: 1, z: 1 }, inside)).toBeUndefined();
    expect(restoreChosenWaypoint({ kind: 'landmark', id: 'neni', x: 1, z: 1 }, () => null, () => null)).toBeNull();
    expect(restoreChosenWaypoint({ kind: 'duty', id: 'neni', x: 1, z: 1 }, () => null, () => null)).toBeNull();
    expect(restoreChosenWaypoint({ kind: 'station', id: 'neni', x: 1, z: 1 }, () => null, () => null)).toBeNull();
  });
});

it('pěší směna po obnově dál nabízí práci a po skončení cíl nezůstane', () => {
  const [x, z] = JOBS.leaflets.route[0];
  const offers: string[] = [];
  const map = { waypoint: null as Waypoint | null };
  const jobs = new Jobs({
    player: { pos: { x, y: 0, z } },
    time: { abs: 1000, today: { wd: 1 }, seconds: 10 * 3600 },
    hud: { notify() {}, setMission() {} },
    economy: { earn() { return true; } },
    canTravel: true,
    offerInteraction(item: { label: string }) { offers.push(item.label); },
  } as never, { extraApps: [], refresh() {} } as never, map, () => false);
  const shift = { job: 'leaflets' as const, elapsed: 10, done: 0, until: 100000, work: null };
  jobs.load(shift);
  const live = map.waypoint;
  expect(live).toBeTruthy();
  expect(saveChosenWaypoint(map.waypoint)).toBeUndefined();
  jobs.update(0.1);
  expect(offers.length).toBeGreaterThan(0);
  expect(map.waypoint).toBe(live);
  jobs.load(shift);
  expect(map.waypoint).toBeTruthy();
  expect(map.waypoint).not.toBe(live);
  offers.length = 0;
  jobs.update(0.1);
  expect(offers.length).toBeGreaterThan(0);
  jobs.load(null);
  expect(map.waypoint).toBeNull();
});

it('výpadek dat ani opakované otevření mapy uložený cíl služby nesmaže', async () => {
  vi.mocked(loadServices).mockRejectedValue(new Error('síť'));
  let finish!: (data: Awaited<ReturnType<typeof loadGroceries>>) => void;
  vi.mocked(loadGroceries).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const map = new MapServices();
  const saved = restoreChosenWaypoint({ kind: 'service', id: 'osm:1', x: 10, z: 0, name: 'Potraviny' }, id => map.targetById(id), () => null)!;
  expect(saved.label).toBe('Potraviny');
  const first = map.open(() => {}, { x: 10, z: 0 });
  expect(saved.label).toBe('Potraviny');
  const second = map.open(() => {}, { x: 10, z: 0 });
  finish({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  await Promise.all([first, second]);
  expect(saved.x).toBe(10);
  expect(saved.label.length).toBeGreaterThan(0);
});

it('index služby vrátí tentýž cíl bez nové kopie', async () => {
  vi.mocked(loadServices).mockResolvedValue(null);
  vi.mocked(loadGroceries).mockResolvedValue({ version: 2, snapshot: '', hours: [], shops: [[1, 10, 0, 0, 0]] });
  const map = new MapServices();
  await map.open(() => {}, { x: 10, z: 0 });
  const a = map.targetById('osm:1');
  const b = map.targetById('osm:1');
  expect(a).toBeTruthy();
  expect(a).toBe(b);
});

it('výlet po načtení vede jen když navigace byla zapnutá', () => {
  let waypoint: Waypoint | null = null;
  const trip = new Trip({
    economy: { hasValidTicket: () => false, balanceAfterEarn: () => 0 } as never,
    hud: { notify() {} },
    player: { pos: { x: 0, y: 0, z: 0 }, swimming: false, godMode: false },
    photo: { taken: new Set() },
    canTravel: () => true,
    getWaypoint: () => waypoint,
    setWaypoint: w => { waypoint = w; },
  });
  trip.load({ done: ['ticket'] });
  expect(waypoint).toBeNull();
  trip.guide();
  expect(waypoint).toBeTruthy();
  expect(trip.serialize()).toMatchObject({ done: ['ticket'], guided: true });
  waypoint = null;
  trip.load({ done: ['ticket'], guided: true });
  expect(waypoint).toBeTruthy();
  expect(saveChosenWaypoint(waypoint)).toBeUndefined();
});
