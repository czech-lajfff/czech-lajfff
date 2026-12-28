import { expect, it, vi } from 'vitest';
import { clearSave, loadSave, sanitizeSave, SAVE_VERSION, writeSave } from '../../src/save/Save';
import { sanitizeJobs } from '../../src/save/jobs';
import { Courier } from '../../src/activities/Courier';
import type { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import type { RoadMissions } from '../../src/missions/RoadMissions';
import type { RoadGraph } from '../../src/roads/RoadGraph';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import type { Phone } from '../../src/ui/Phone';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';

function accept(kind: 'van' | 'ebike' | 'car', id = 5) {
  const time = { abs: 1e9, seconds: 50_400, hours: 14, today: { wd: 3 }, day: 1 };
  const ctx = {
    scene: { add: vi.fn() }, outdoors: true, canTravel: true, player: { mode: 'vehicle', pos: { x: 0, y: 0, z: 0 }, avatar: { setCarry: vi.fn() } },
    weather: { enabled: false, p: { rain: 0, snow: 0 }, temp: 15, seed: 7 }, time, collision: { standAt: () => 0, groundAt: () => ({ y: 0 }), feetAt: () => 0 }, terrain: { heightAt: () => 0 }, hud: { notify: vi.fn() },
  } as unknown as GameCtx;
  const phone = { extraApps: [] as { open: () => [string, string]; act: (a: string, v?: string) => [string, string] }[] };
  const start = vi.fn((_kind: string, _offer: { limit: number }, _hooks?: unknown, _resume?: Record<string, number>) => true);
  const missions = { ratings: {}, current: { id: 'courier:1' }, busy: () => false, start, refreshTarget: vi.fn(), expire: vi.fn(), radio: { send: vi.fn() } };
  const courier = new Courier(ctx, { current: { kind, pos: { x: 0, y: 0, z: 0 }, heading: 0 }, vehicles: [], addVehicle: vi.fn() } as unknown as VehicleManager, phone as unknown as Phone, vi.fn(),
    missions as unknown as RoadMissions, () => ({ routeXZ: () => ({ length: 900 }) }) as unknown as RoadGraph, {} as PeopleRenderer, { doors: [], settled: () => true } as unknown as Places);
  const place = (x: number, z: number, label: string) => ({ x, z, label }), groceries = kind === 'van';
  courier.accept({ id, shop: place(100, 0, 'Výdej'), drop: place(600, 0, 'A'), extra: [place(900, 500, 'B'), place(-800, 200, 'C')], groceries, basket: false });
  const stops = () => [courier.order!, ...(courier as unknown as { pending: NonNullable<Courier['order']>[] }).pending];
  /** krok zakázky; `clock` = čas mise, který v pauze stojí */
  const update = (clock: number, dt: number) => (courier as unknown as { update(m: unknown, dt: number): boolean }).update({ id: 'courier:1', clock, step: 0 }, dt);
  return { courier, missions, notify: ctx.hud.notify, expire: missions.expire, update, time, stops, start, screen: (a?: string, v?: string) => a ? phone.extraApps[0].act('ap:courier:' + a, v) : phone.extraApps[0].open() };
}

it('dodávka má u každé zastávky půlhodinové okno a zakázka trvá aspoň do posledního z nich', () => {
  const { stops, start, time } = accept('van');
  expect(stops().map((s) => s.drop.label).sort()).toEqual(['A', 'B', 'C']);
  for (const s of stops()) {
    expect(s.window!.id).toBe(s.id);
    expect(s.window!.to - s.window!.from).toBe(1800);
    expect(s.limit).toBe(s.window!.to - time.abs);
  }
  expect(start.mock.calls[0][1].limit).toBeGreaterThan(Math.max(...stops().map((s) => s.limit)));
});

it('zákazníci si okna nevybírají podle vzdálenosti, první zastávka se mezi zakázkami liší', () => {
  expect(new Set(Array.from({ length: 12 }, (_, i) => accept('van', i + 1).stops()[0].drop.label)).size).toBeGreaterThan(1);
});

it('telefon ukáže okna a po změně pořadí i zastávku, kterou řidič nestihne', () => {
  const { stops, screen, time } = accept('van');
  for (const s of stops()) s.stage = 'deliver';
  const [first, second] = stops();
  Object.assign(first.window!, { from: time.abs, to: time.abs + 400 });
  Object.assign(second.window!, { from: time.abs + 1200, to: time.abs + 3000 });
  Object.assign(stops()[2].window!, { from: time.abs + 1200, to: time.abs + 9000 });
  const before = screen()[1], after = screen('next', String(second.id))[1];
  expect(before).toContain('14:00–14:06');
  expect(before).not.toContain('nestihneš');
  expect(after).toContain('nestihneš');
});

it('hodinová pauza okna posune, zakázka pokračuje a nic nepropadne', () => {
  const { courier, notify, stops, update, time, expire } = accept('van');
  time.abs += 0.1; time.seconds += 0.1;
  update(0, 0.1);
  const before = stops().map((s) => s.left);
  time.abs += 3600.1; time.seconds += 3600.1; // hodiny se po pauze srovnaly se skutečností
  update(0.1, 0.1);
  expect(expire).not.toHaveBeenCalled();
  expect(courier.order).not.toBeNull();
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('posunula'), 'info', 7000);
  stops().forEach((s, i) => expect(s.left).toBeCloseTo(before[i] - 0.1, 3));
});

it('běžící simulace okna neposouvá, propadnou až po termínu', () => {
  const { stops, update, time, expire } = accept('van');
  const to = stops()[0].window!.to;
  for (let clock = 0; time.abs <= to + 301; clock += 2) { time.abs += 2; time.seconds += 2; update(clock, 2); }
  expect(stops()[0].window!.to).toBe(to);
  expect(expire).toHaveBeenCalled();
});

it('jídlo na kole okna nemá, platí dál limit', () => {
  for (const s of accept('ebike').stops()) expect(s.window).toBeUndefined();
});

it('škoda z jízdy se po načtení nesmaže, sníží nejbližší předání', () => {
  const loss = { roughEvents: 1, impacts: 1, redLights: 0, vehicleDamage: 80, propertyDamage: 40 };
  const { courier, missions } = accept('ebike');
  const clean = { roughEvents: 0, impacts: 0, redLights: 0, vehicleDamage: 0, propertyDamage: 0 };
  Object.assign(missions.current, { clock: 90, ...clean });
  expect(courier.saveJob().courierRun).not.toHaveProperty('loss');
  Object.assign(missions.current, loss);
  const saved = JSON.parse(JSON.stringify(courier.saveJob()));
  expect(saved.courierRun.loss).toEqual(loss);

  const next = accept('ebike');
  next.courier.order = null;
  next.courier.loadJob(saved);
  expect(next.start.mock.lastCall![3]).toEqual({ step: 0, clock: 90, ...loss, damage: 120 });
});

it('uložení hned po přijetí nákupu zachová dodávku i před prvním snímkem', () => {
  const { courier, missions } = accept('van');
  Object.assign(missions.current, { clock: 0 });
  const saved = sanitizeJobs(JSON.parse(JSON.stringify(courier.saveJob())));
  expect(saved.courierRun).toMatchObject({ loaded: false, done: 0, vehicle: { kind: 'van' } });
  expect(saved.courierRun?.stops).toHaveLength(3);
});

it.each([0, 1])('rozvoz autem po vyzvednutí a po %i předáních obnoví zbývající cíle', done => {
  const { courier, missions } = accept('car');
  Object.assign(missions.current, { clock: 115 });
  courier.order!.stage = 'deliver';
  if (done) {
    courier['done'] = done;
    courier.order = courier['pending'].shift()!;
    courier.order.stage = 'deliver';
  }
  courier.order!.drop.address = { street: 'Dlouhá', number: '1' };
  const saved = sanitizeJobs(JSON.parse(JSON.stringify(courier.saveJob())));
  expect(saved.courierRun?.vehicle?.kind).toBe('car');
  const next = accept('car');
  next.courier.order = null;
  const { x, z } = courier.order!.drop;
  next.courier['addresses'] = new Map([['way/1', { id: 'way/1', x, z, street: 'Dlouhá', number: '1' }]]);
  next.courier['places'].doors.push({ x: x + 3, z, buildingId: 1 } as never);
  next.courier['ctx'].collision.freeSpot = (px, pz) => ({ x: px, z: pz });
  next.courier.loadJob(saved);
  expect(next.start.mock.lastCall![3]).toMatchObject({ step: done + 1, clock: 115 });
  expect(next.stops()).toHaveLength(3 - done);
  expect(next.courier.order!.wp).toMatchObject({ x: x + 3, z });
  expect(next.courier['vehicles'].addVehicle).toHaveBeenCalledWith(expect.objectContaining({ kind: 'car', paid: true }), 0);
});

it('vlastní vůz se nezdvojí a bez něj se rozvoz bezpečně přeruší', () => {
  const { courier, missions } = accept('car');
  Object.assign(missions.current, { clock: 35 });
  const car = courier['vehicles'].current!;
  car.owned = true;
  const saved = sanitizeJobs(JSON.parse(JSON.stringify(courier.saveJob())));
  const next = accept('car');
  next.courier.order = null;
  next.courier.loadJob(saved);
  expect(next.courier.order).toBeNull();
  next.courier['vehicles'].vehicles.push(car);
  next.courier.loadJob(saved);
  expect(next.courier['ride']?.vehicle).toBe(car);
  expect(next.courier['vehicles'].addVehicle).not.toHaveBeenCalled();
  expect(next.courier.order!.drop.x).toBe(courier.order!.drop.x);
});

it('neznámé nebo neúplné auto nepřevádí rozvoz na pěší', () => {
  const { courier, missions } = accept('car');
  Object.assign(missions.current, { clock: 35 });
  const run = courier.saveJob().courierRun!;
  for (const vehicle of [{ ...run.vehicle, kind: 'plane' }, { ...run.vehicle, y: undefined }]) {
    const jobs = sanitizeJobs({ courierRun: { ...run, vehicle } });
    expect(jobs.courierRun).toBeUndefined();
    expect(jobs.interrupted?.kind).toBe('courier');
  }
});

it('přes uložení a načtení rozliší starou vlastní dodávku, cizí dodávku a sedan', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const def = { pos: [120, -340] as [number, number], heading: 0, money: 1500 };
  try {
    for (const x of [0, 100, null]) {
      const kind = x === null ? 'car' : 'van';
      const { courier, missions, stops } = accept(kind);
      if (kind === 'car') Object.assign(courier['vehicles'].current!, { carSpec: { body: 'sedan' } });
      for (const stop of stops()) stop.stage = 'deliver';
      Object.assign(missions.current, { clock: 115 });
      const save = sanitizeSave({ v: SAVE_VERSION, ...def }, def)!;
      save.jobs.courierRun = courier.saveJob().courierRun;
      // Starší formát zapisoval i vlastní dodávku jako obyčejnou „van“.
      if (x !== null) save.ownCar = { body: 'van', x, y: 0, z: 0, h: 0, ticket: false };
      expect(writeSave(save)).toBe(true);
      const restored = loadSave(def)!;
      const next = accept(kind).courier;
      next.order = null;
      const fleet = next['vehicles'], own = fleet.current!;
      if (restored.ownCar) {
        Object.assign(own, { owned: true, payloadKg: 0 });
        own.pos.x = restored.ownCar.x;
        fleet.vehicles.push(own);
      }
      next.loadJob(restored.jobs);
      if (x === null) expect(next['ride']?.vehicle.carSpec?.body).toBe('sedan');
      else {
        expect(next['van'] === own).toBe(x === 0);
        expect(next['van']!.payloadKg).toBeGreaterThan(0);
        expect(own.payloadKg > 0).toBe(x === 0);
      }
      expect(fleet.addVehicle).toHaveBeenCalledTimes(x === 0 ? 0 : 1);
    }
  } finally { clearSave(); vi.unstubAllGlobals(); }
});
