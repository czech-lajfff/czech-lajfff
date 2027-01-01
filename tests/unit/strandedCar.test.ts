import { Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { getLanguage, setLanguage, tIn } from '../../src/i18n';
import { type Vehicle, VehicleManager } from '../../src/vehicles/Vehicles';
import { marathonRoadClosed } from '../../src/attractions/calendar';
import { scene } from './support/marathonScene';

function setup(...distances: number[]) {
  const car = { pos: new Vector3(), heading: 0, owned: true, parked: true, paid: true, kind: 'car', spec: { cam: [0, 0] } } as Vehicle;
  const notify = vi.fn(), travelReady = vi.fn(() => true);
  const fleet: VehicleManager = Object.assign(Object.create(VehicleManager.prototype), {
    ctx: {
      world: { travelReady }, cityPos: car.pos, terrain: { heightAt: () => 0 }, collision: { standAt: () => 0, groundAt: () => ({ y: 0 }), inside: () => false, resolve: () => ({ hit: false }) },
      hud: { notify }, outdoors: true, player: { mode: 'foot', setVisible() {} }, rig: { setMode() {} },
    },
    parkSpots: distances.map(x => ({ x, z: 0, h: 0 })), parkingClosed: (x: number) => x === 0, roadClosed: () => true,
    vehicles: [car], version: 1, place: vi.fn(), onEnter: [], licenseBanActive: () => false,
  });
  return { fleet, car, notify, travelReady };
}

it('jen při přesunu kvůli uzavírce hledá nejbližší volné místo až do 800 m včetně', () => {
  for (const [spots, nearest] of [[[801, 800], 800], [[800, 499, 720], 499]] as const) {
    const { car, fleet, notify } = setup(...spots);
    expect(fleet.deliverySpot()).toBeUndefined();
    expect(fleet.relocateParked(car, () => false)).toBe(false);
    expect(fleet.strandedCar).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
    expect(fleet.relocateParked(car, () => true)).toBe(true);
    expect(car.pos.x).toBe(nearest);
  }
});

it('po načtení ulice ohlásí chybějící místo jednou a po otevření dovolí odjet', () => {
  const { car, fleet, notify, travelReady } = setup(800.01);
  travelReady.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValueOnce(false);
  fleet.relocateParked(car, () => true);
  fleet.relocateParked(car, () => true);
  expect(travelReady).toHaveBeenLastCalledWith(0, 0, 800);
  expect(notify).not.toHaveBeenCalled();
  expect(fleet.strandedCar).toBeUndefined();
  for (let i = 0; i < 3; i++) expect(fleet.relocateParked(car, () => false)).toBe(false);
  expect(notify).toHaveBeenCalledTimes(1);
  expect(notify.mock.calls[0][0]).toContain('po závodě');
  expect(tIn('en', 'own.stranded')).toContain('after the race');
  expect(car.pos.toArray()).toEqual([0, 0, 0]);
  expect(fleet.strandedCar).toBe(car);
  fleet.enter(car);
  expect(car.parked).toBe(true);
  fleet.roadClosed = () => false;
  expect(fleet.strandedCar).toBeUndefined();
  fleet.enter(car);
  expect(fleet.current).toBe(car);
});

it('v Podolí běžci obejdou vůz v uzavírce a po jejím skončení se vrátí na původní stopu', async () => {
  const { a, m, pos } = await scene();
  const { car, fleet } = setup();
  Object.assign(a.deps, { vehicles: fleet });
  const point = m.positionAtKm(21.1)!;
  Object.assign(pos, point);
  a.hour = 623 / 60;
  m.update(0);
  const near = () => m.runnerPositions.filter(r => Math.hypot(r.x - pos.x, r.z - pos.z) < 12);
  const before = near();
  expect(before.length).toBeGreaterThan(0);
  const hit = before[0];
  car.pos.set(hit.x, 0, hit.z);
  car.heading = point.h;
  fleet.parkingClosed = () => true;
  fleet.relocateParked(car, () => true);
  m.update(0);
  for (const old of before) {
    const r = m.runnerPositions.find(p => p.rank === old.rank)!;
    expect(r).toBeDefined();
    const x = r.x - hit.x, z = r.z - hit.z, c = Math.cos(car.heading), s = Math.sin(car.heading);
    const side = Math.max(0, Math.abs(x * c - z * s) - 1.15), end = Math.max(0, Math.abs(x * s + z * c) - 2.8);
    expect(Math.hypot(side, end)).toBeGreaterThanOrEqual(0.36);
  }
  fleet.roadClosed = () => false;
  m.update(0);
  expect(near()).toEqual(before);
});

it.each([
  [2, 23, 59, false], [3, 1, 0, false], [3, 8, 52, false], [3, 10, 23, true], [3, 11, 44, false],
] as const)('Podolí %i. května v %i h %i min, zákaz jízdy %s', (d, hour, minute, blocked) => {
  const { car, fleet, notify } = setup();
  fleet.parkingClosed = () => d === 3 && hour * 60 + minute < 704;
  fleet.roadClosed = () => marathonRoadClosed({ y: 2026, m: 5, d }, hour + minute / 60, 21.1);
  fleet.relocateParked(car, () => true);
  expect(notify).toHaveBeenCalledTimes(blocked ? 1 : 0);
  fleet.enter(car);
  expect(car.parked).toBe(blocked);
});

it('po načtení další ulice zopakuje přesun i po upozornění', () => {
  const { car, fleet, notify } = setup();
  expect(fleet.relocateParked(car, () => true)).toBe(false);
  expect(fleet.strandedCar).toBe(car);
  fleet['parkSpots'].push({ x: 620, z: 0, h: 0 });
  expect(fleet.relocateParked(car, () => true)).toBe(true);
  expect(car.pos.x).toBe(620);
  expect(fleet.strandedCar).toBeUndefined();
  expect(notify).toHaveBeenCalledTimes(1);
});

it.each(['cs', 'en'] as const)('výzva u auta se po otevření ulice sama vrátí k nástupu (%s)', lang => {
  const previous = getLanguage();
  try {
    setLanguage(lang);
    const { car, fleet, notify } = setup();
    Object.assign(car, { label: tIn(lang, 'own.title') });
    const label = () => fleet['entryLabel'](car);
    const enter = tIn(lang, 'veh.enter', { name: car.label, fee: '' });
    expect(label()).toBe(enter);
    fleet.relocateParked(car, () => true);
    expect(label()).toBe(lang === 'cs' ? 'Proč nemůžu vyjet?' : 'Why can’t I drive off?');
    fleet.enter(car);
    expect(notify).toHaveBeenLastCalledWith(tIn(lang, 'own.stranded'));
    expect(car.parked).toBe(true);
    fleet.roadClosed = () => false;
    expect(label()).toBe(enter);
  } finally {
    setLanguage(previous);
  }
});
