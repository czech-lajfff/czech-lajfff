import { preparedTest } from '../lib/preparedTest';
import { Mesh, Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OwnCarSave } from '../../src/vehicles/ownCar';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

type Zones = { rings: number[][]; mixed: number[][] };
const ZONES: Zones = { rings: [[-1000, -2000, 1000, -2000, 1000, 1000, -1000, 1000]], mixed: [] };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

async function makeApp(loadParkingZones: () => Promise<Zones>) {
  vi.resetModules();
  vi.doMock('../../src/vehicles/parkingZonesLoader', () => ({
    initialParkingZones: null,
    loadParkingZones,
  }));
  // nálepka se kreslí na plátno, které Node nemá
  vi.doMock('../../src/vehicles/taxiSticker', () => ({ STICKER_RANGE: 30, placeSticker: vi.fn(), taxiSticker: () => new Mesh() }));
  const { OwnCarApp } = await import('../../src/ui/phoneOwnCar');
  const ctx = {
    world: { has: () => true },
    time: { abs: 1000 },
    economy: { spend: vi.fn(() => true) },
    hud: { notify: vi.fn() },
    player: { pos: new Vector3(120, 0, -340), spawn: vi.fn(), godMode: false },
    cityPos: { x: 120, z: -340 },
    canTravel: true,
    rig: { target: new Vector3(), snap: vi.fn() },
    collision: { groundAt: () => ({ y: 0 }) },
  };
  const fleet = {
    vehicles: [] as unknown[],
    ctx,
    bores: [],
    onEnter: [] as ((v: unknown) => void)[],
    onExit: [] as ((v: unknown) => void)[],
    current: undefined as unknown,
    version: 0,
    addVehicle(v: { pos: { y: number } }, y?: number) { v.pos.y = y ?? 0; this.vehicles.push(v); },
    deliverySpot: () => ({ x: 120, z: -340, h: 0 }),
  };
  const save = vi.fn();
  const app = new OwnCarApp(ctx as never, fleet as unknown as VehicleManager, {} as never, save);
  return { app, ctx, fleet, save };
}

// První překlad modulů vozidel trvá v CI skoro celou mez testu, proto běží předem po částech.
for (const load of [
  () => import('../../src/vehicles/cockpit'), () => import('../../src/vehicles/models'), () => import('../../src/vehicles/StreetParking'),
  () => import('../../src/vehicles/Vehicles'), () => import('../../src/ui/phoneOwnCar'),
]) beforeAll(async () => {
  await load();
  vi.resetModules();
}, 5000);

afterEach(() => {
  vi.doUnmock('../../src/vehicles/parkingZonesLoader');
  vi.restoreAllMocks();
  vi.resetModules();
});

describe('vlastní auto při odloženém načtení parkovacích zón', () => {
  it('při koupi převezme i výšku vybraného stání', async () => {
    const { app, fleet } = await makeApp(async () => ZONES);
    fleet.deliverySpot = () => ({ x: 120, z: -340, h: 0, y: 10.51 });
    app.act('ownBuy', 'van');
    app.act('ownConfirm');
    await flush();
    expect(app.serialize()?.y).toBe(10.51);
  });

  it('do načtení zón serialize() vrátí původní uložené hodnoty i po selhání stahování', async () => {
    const first = deferred<Zones>();
    const second = deferred<Zones>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { app, ctx } = await makeApp(load);
    const original: OwnCarSave = {
      body: 'van', x: 120, z: -340, y: 0, h: 0.6, tunnelId: 28273612, sinceAbs: 500, ticket: true,
    };
    const vehicle = app.load(original)!;
    expect(vehicle).toBeTruthy();
    expect(app.serialize()).toEqual(original);

    first.reject(new Error('stahování zón selhalo'));
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(app.serialize()).toEqual(original);

    ctx.time.abs = 2000;
    app.open();
    expect(load).toHaveBeenCalledTimes(2);
    second.resolve(ZONES);
    await flush();
    expect(app.serialize()).toMatchObject({ sinceAbs: 500, ticket: true });
  });

  it('začátek parkování při odstavení je čas odstavení, ne dokončení stahování zón', async () => {
    const zones = deferred<Zones>();
    const load = vi.fn(() => zones.promise);
    const { app, ctx, fleet } = await makeApp(load);
    const vehicle = app.load({ body: 'van', x: 120, z: -340, y: 0, h: 0.6, ticket: false })!;
    ctx.time.abs = 2000;
    fleet.onExit.forEach((f) => f(vehicle));
    expect(app.serialize()?.sinceAbs).toBe(2000);

    ctx.time.abs = 5000;
    zones.resolve(ZONES);
    await flush();
    expect(app.serialize()?.sinceAbs).toBe(2000);
  });

  it('nastoupení a nové odstavení během stahování nepoužijí starý výsledek', async () => {
    const zones = deferred<Zones>();
    const load = vi.fn(() => zones.promise);
    const { app, ctx, fleet } = await makeApp(load);
    const vehicle = app.load({ body: 'van', x: 120, z: -340, y: 0, h: 0.6, ticket: false })!;

    ctx.time.abs = 2000;
    fleet.onExit.forEach((f) => f(vehicle));
    ctx.time.abs = 2500;
    fleet.current = vehicle;
    fleet.onEnter.forEach((f) => f(vehicle));
    ctx.time.abs = 2600;
    fleet.current = undefined;
    fleet.onExit.forEach((f) => f(vehicle));

    ctx.time.abs = 5000;
    zones.resolve(ZONES);
    await flush();
    expect(app.serialize()?.sinceAbs).toBe(2600);
    expect(ctx.hud.notify).toHaveBeenCalledTimes(1);
  });

  it('jiný vůz během stahování nepřevezme starý výsledek předchozího vozu', async () => {
    const zones = deferred<Zones>();
    const load = vi.fn(() => zones.promise);
    const { app, ctx, fleet } = await makeApp(load);
    const first = app.load({ body: 'van', x: 120, z: -340, y: 0, h: 0.6, ticket: false })!;
    ctx.time.abs = 2000;
    fleet.onExit.forEach((f) => f(first));

    ctx.time.abs = 3000;
    const second = app.load({ body: 'hatchback', x: 10, z: 10, y: 0, h: 0, sinceAbs: 400, ticket: true })!;
    expect(second).not.toBe(first);
    ctx.time.abs = 5000;
    zones.resolve(ZONES);
    await flush();
    const saved = app.serialize()!;
    expect(saved).toMatchObject({ body: 'hatchback', sinceAbs: 400, ticket: true });
    expect(ctx.hud.notify).not.toHaveBeenCalled();
  });
});

preparedTest('odtažení při uzavírce zachová vůz a zneplatní starou zónu i po uložení', 1, async function* () {
  const request = deferred<Zones>();
  const { app, ctx, fleet, save } = await makeApp(() => request.promise);
  const old: OwnCarSave = { body: 'estate', x: 120, z: -340, y: 0, h: 0, sinceAbs: 1, ticket: false };
  const v = app.load(old)!;
  Object.assign(fleet, { relocateParked: (car: typeof v) => {
    if (car.pos.x !== 120) return false;
    car.pos.set(220, 0, -340);
    return true;
  } });
  app.relocate(() => true);
  app.relocate(() => true);
  request.resolve(ZONES);
  await flush();
  expect(fleet.vehicles).toEqual([v]);
  expect(save).toHaveBeenCalledTimes(1);
  expect(ctx.hud.notify).toHaveBeenCalledTimes(1);
  const { readOwnCar } = await import('../../src/vehicles/ownCar');
  const moved = readOwnCar(app.serialize())!;
  expect(moved).toMatchObject({ body: 'estate', x: 220, relocated: true, sinceAbs: undefined });
  yield;
  const next = await makeApp(async () => ZONES);
  const loaded = next.app.load(moved)!;
  next.ctx.time.abs += 86400;
  next.fleet.onEnter[0](loaded);
  expect(next.ctx.economy.spend).not.toHaveBeenCalled();
  next.fleet.onExit[0](loaded);
  expect(next.app.serialize()?.relocated).toBeUndefined();
});

it('lístek vyprší během uzavírky bez náhradního místa, po načtení a odjezdu nepřijde pokuta', async () => {
  const { app, ctx, fleet, save } = await makeApp(async () => ZONES);
  const car = app.load({ body: 'estate', x: 120, z: -340, y: 0, h: 0, sinceAbs: 900, ticket: true })!;
  await flush();
  expect(app.serialize()?.ticket).toBe(true);
  Object.assign(fleet, { strandedCar: car, relocateParked: () => false });
  app.relocate(() => true);
  app.relocate(() => true);
  expect(save).toHaveBeenCalledTimes(1);
  expect(app.refresh()[1]).toContain('Pokutu nedostaneš');
  ctx.time.abs += 7200;
  const { readOwnCar } = await import('../../src/vehicles/ownCar');
  const held = readOwnCar(app.serialize())!;
  expect(held).toMatchObject({ x: 120, z: -340, stranded: true, ticket: false, sinceAbs: undefined });
  expect(held.relocated).toBeUndefined();
  const next = await makeApp(async () => ZONES);
  next.ctx.time.abs = ctx.time.abs;
  const restored = next.app.load(held)!;
  await flush();
  next.fleet.onEnter[0](restored);
  expect(next.ctx.economy.spend).not.toHaveBeenCalled();
  next.fleet.onExit[0](restored);
  expect(next.app.serialize()?.stranded).toBeUndefined();
});

for (const state of ['relocated', 'stranded'] as const) preparedTest(`zápis taxi přežije načtení i nové uložení vozu, který je ${state}`, 1, async function* () {
  const { readOwnCar } = await import('../../src/vehicles/ownCar');
  const saved = { body: 'estate', x: 120, z: -340, y: 0, h: 0, ticket: false, [state]: true, taxi: true };
  let car = readOwnCar(saved)!;
  for (let i = 0; i < 2; i++) {
    if (i === 1) yield;
    const { app } = await makeApp(async () => ZONES);
    const v = app.load(car)!;
    await flush();
    expect(app.taxi).toBe(true);
    expect(v.hasSticker).toBe(true);
    car = readOwnCar(JSON.parse(JSON.stringify(app.serialize())))!;
    expect(car).toMatchObject({ [state]: true, taxi: true });
  }
});
