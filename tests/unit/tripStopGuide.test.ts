import { expect, it, vi } from 'vitest';
import type { Waypoint } from '../../src/activities/Activities';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { rideGoal } from '../../src/activities/tripLogic';
import { GameTime } from '../../src/core/GameTime';
import { Transit } from '../../src/transit/Transit';
import { signSpot } from '../../src/transit/funicularTrack';

function transitFixture(state: object): Transit {
  return Object.assign(Object.create(Transit.prototype), state) as Transit;
}

it.each([
  ['tram', ['ticket', 'orloj', 'bridge']],
  ['funicular', ['ticket', 'orloj', 'bridge', 'tram']],
] as const)('Výlet čeká na přesný nástupní bod (%s) a respektuje změnu cíle', (kind, done) => {
  const hud = { notify: vi.fn() };
  let active: Waypoint | null = null;
  const setWaypoint = vi.fn((point: Waypoint | null) => { active = point; });
  const stopTarget = vi.fn((): { x: number; z: number; near: number } | null => null);
  const deps = {
    economy: new Economy(hud, new GameTime()), hud,
    player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set<string>() }, canTravel: () => true,
    getWaypoint: () => active, setWaypoint, stopTarget,
  };
  const trip = new Trip(deps);
  trip.load({ done: [...done] });
  trip.guide();
  expect(active).toMatchObject({ near: 0 });

  const pole = { x: -1215.21, z: -51.81, near: 5 };
  stopTarget.mockReturnValue(pole);
  trip.update(0.5);
  expect(stopTarget).toHaveBeenLastCalledWith(kind, trip.next?.target);
  expect(active).toMatchObject(pole);
  expect(setWaypoint).toHaveBeenCalledTimes(2);
  trip.update(0.5);
  expect(setWaypoint).toHaveBeenCalledTimes(2);

  const playerTarget = { x: 4, z: 9, label: 'Vlastní cíl' };
  active = playerTarget;
  stopTarget.mockReturnValue({ ...pole, z: -54 });
  trip.update(0.5);
  expect(active).toBe(playerTarget);
  expect(setWaypoint).toHaveBeenCalledTimes(2);
});

it('nástupní bod čte označník správného směru, i když opačný směr leží blíž', () => {
  const origin = [-1210.9, -51.4] as const;
  const from = { name: 'Malostranské náměstí', x: origin[0], z: origin[1] };
  const to = { name: 'Újezd', x: -1203.3, z: 647.7 };
  const line = (stops: { name: string; x: number; z: number }[]) => ({ route: { mode: 'tram' }, variant: { stops } });
  const pole = { x: -1215, z: -52 };
  const transit = transitFixture({
    stops: [
      { ...from, mode: 'tram', calls: [{ line: line([to, from]), i: 1 }] },
      { ...pole, h: 0, mode: 'tram', calls: [{ line: line([from, to]), i: 0 }] },
    ],
    poles: new Map([['-1215,-52', pole]]),
    ctx: { world: { tiles: new Map(), travelReady: () => true } },
  });
  const at = transit.navigationStop('tram', origin,
    (service, i) => rideGoal('tram', service.variant.stops, i) === 'tram');
  expect(at).toEqual({ ...pole, near: 5 });
});

it('lanovka vede k označníku u vstupu do stanice, který už používá Doprava', () => {
  const origin = [-1275.3, 538.8] as const;
  const from = { name: 'Újezd', x: origin[0], z: origin[1] };
  const to = { name: 'Petřín', x: -1767.6, z: 620.8 };
  const pose = { x: from.x, y: 0, z: from.z, heading: 0, tilt: 0, seat: 0 };
  const sign = signSpot(from.name, pose)!;
  const pole = { x: sign.x + 0.3, z: sign.z };
  const transit = transitFixture({
    stops: [
      { ...from, x: from.x - 3, h: 0, mode: 'funicular', calls: [] },
      { ...from, h: Math.PI, mode: 'funicular', calls: [] },
    ],
    lines: [{ route: { mode: 'funicular' }, variant: { stops: [from, to] } }],
    funicularPoses: new Map([[from.name, pose]]),
    poles: new Map([[`${sign.x},${sign.z}`, pole]]),
    ctx: { world: { tiles: new Map(), travelReady: () => true,
      tramClear: { fitStop: (x: number, z: number, ox: number) => ({ x: x - ox * 0.3, z }) },
    } },
  });
  const at = transit.navigationStop('funicular', origin,
    (service, i) => rideGoal('funicular', service.variant.stops, i) === 'funicular');
  expect(at).toEqual({ ...pole, near: 5 });
});

function stopBeforePlacement(blocked: boolean) {
  const origin = [-1210.9, -51.4] as const;
  const stop = { name: 'Malostranské náměstí', x: -1215, z: -52, h: 0, mode: 'tram' };
  const line = { route: { mode: 'tram' }, variant: { stops: [
    { name: 'Malostranské náměstí', x: origin[0], z: origin[1] },
    { name: 'Újezd', x: -1203.3, z: 647.7 },
  ] } };
  const travelReady = vi.fn(() => false);
  const tramClear = { blocked: vi.fn((_x: number, _z: number) => blocked) };
  const poles = new Map<string, { x: number; z: number }>();
  const player = { pos: { x: 0, z: 0 } };
  const offerInteraction = vi.fn();
  const transit = transitFixture({
    stops: [{ ...stop, calls: [{ line, i: 0 }] }],
    poles, ferryStops: [], railPoints: [], nightStops: [],
    departures: { read: () => '12 → Sídliště Barrandov' }, linkedNight: { read: () => null },
    ctx: {
      world: { tiles: new Map([['-3,-1', { data: { roads: [] } }]]), travelReady, tramClear },
      time: { date: new Date(2026, 11, 29), seconds: 21 * 3600 }, player, offerInteraction,
    },
  });
  const resolveStop = () => transit.navigationStop('tram', origin,
    (service, i) => rideGoal('tram', service.variant.stops, i) === 'tram');
  const expectDeparturesAt = (point: { x: number; z: number }) => {
    player.pos = point;
    (transit as unknown as { offerInfo(): void }).offerInfo();
    expect(offerInteraction).toHaveBeenLastCalledWith(expect.objectContaining({
      key: 'KeyE', label: expect.stringContaining('12 → Sídliště Barrandov'),
    }));
  };
  return { stop, poles, resolveStop, travelReady, tramClear, expectDeparturesAt };
}

it('jízdní řád nepotvrdí příchod před osazením označníku vzdáleného o 14 m', () => {
  const { stop, poles, resolveStop, travelReady, tramClear, expectDeparturesAt } = stopBeforePlacement(false);
  expect(resolveStop()).toEqual({ x: stop.x, z: stop.z, near: 0 });
  tramClear.blocked.mockImplementation((_x, z) => z < stop.z + 14);
  travelReady.mockReturnValue(true);
  const shifted = { x: stop.x, z: stop.z + 14 };
  expect(resolveStop()).toEqual({ ...shifted, near: 5 });
  expect(poles.get(`${stop.x},${stop.z}`)).toEqual(shifted);
  expectDeparturesAt(shifted);
});

it('po načtení bez bezpečného místa pro označník uzná dosah odjezdů u zastávky', () => {
  const { stop, resolveStop, travelReady, tramClear, expectDeparturesAt } = stopBeforePlacement(true);
  travelReady.mockReturnValue(true);
  expect(resolveStop()).toEqual({ x: stop.x, z: stop.z, near: 5 });
  expect(tramClear.blocked).toHaveBeenCalled();
  expectDeparturesAt(stop);
});

it('označník z částečně načtené ulice nedovolí příjezd ani po zpřesnění zastaralé cache', () => {
  const { stop, poles, resolveStop, travelReady, tramClear } = stopBeforePlacement(false);
  const key = `${stop.x},${stop.z}`;
  poles.set(key, { x: stop.x, z: stop.z });
  expect(resolveStop()).toEqual({ x: stop.x, z: stop.z, near: 0 });

  travelReady.mockReturnValue(true);
  const shifted = { x: stop.x, z: stop.z + 14 };
  tramClear.blocked.mockImplementation((_x, z) => z < shifted.z);
  expect(resolveStop()).toEqual({ ...shifted, near: 5 });
  expect(poles.get(key)).toEqual(shifted);
});

it('výzva k nástupu respektuje směr konkrétního spoje, projeté zastávky a uzavírku', () => {
  const ranges = vi.fn<() => number[]>(() => []);
  const offerInteraction = vi.fn();
  const names = ['Malostranské náměstí', 'Hellichova', 'Újezd', 'Švandovo divadlo'];
  const car = {
    kind: 'tram', s: 10, speed: 0, dwell: 6, stoppedAt: 0, next: 1,
    mesh: { visible: true }, length: 30,
    line: {
      track: {}, stopS: [10, 300, 710, 900], route: { short: '12' },
      variant: { stops: names.map(name => ({ name })), headsign: 'Konečná' },
    },
  };
  const transit = transitFixture({
    enabled: true, cars: [car], guideTram: () => true,
    lineActive: () => true, distToCar: () => 1,
    closure: { active: true, prepare: vi.fn(), ranges },
    ctx: { player: { pos: { x: 0, z: 0 } }, offerInteraction },
  });
  const label = () => {
    (transit as unknown as { offerBoarding(): void }).offerBoarding();
    return offerInteraction.mock.calls.at(-1)?.[0].label as string;
  };
  expect(label()).toContain('· jede na Újezd');
  ranges.mockReturnValue([600, 650]);
  expect(label()).not.toContain('· jede na Újezd');
  ranges.mockReturnValue([800, 850]);
  expect(label()).toContain('· jede na Újezd');

  // Stejná linka v opačném směru má Újezd už za sebou.
  car.line.variant.stops = ['Újezd', 'Hellichova', 'Malostranské náměstí', 'Malostranská'].map(name => ({ name }));
  Object.assign(car, { s: 710, stoppedAt: 2, next: 3 });
  ranges.mockReturnValue([]);
  expect(label()).not.toContain('· jede na Újezd');
});
