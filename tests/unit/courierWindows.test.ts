import { expect, it, vi } from 'vitest';
import { sanitizeJobs } from '../../src/save/jobs';
import { Courier } from '../../src/activities/Courier';
import type { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import type { RoadMissions } from '../../src/missions/RoadMissions';
import type { RoadGraph } from '../../src/roads/RoadGraph';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import type { Phone } from '../../src/ui/Phone';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';

function accept(kind: 'van' | 'ebike', id = 5) {
  const time = { abs: 1e9, seconds: 50_400, hours: 14, today: { wd: 3 }, day: 1 };
  const ctx = {
    scene: { add: vi.fn() }, outdoors: true, canTravel: true, player: { mode: 'vehicle', pos: { x: 0, y: 0, z: 0 }, avatar: { setCarry: vi.fn() } },
    weather: { enabled: false, p: { rain: 0, snow: 0 }, temp: 15, seed: 7 }, time, collision: { standAt: () => 0, groundAt: () => ({ y: 0 }), feetAt: () => 0 }, terrain: { heightAt: () => 0 }, hud: { notify: vi.fn() },
  } as unknown as GameCtx;
  const phone = { extraApps: [] as { open: () => [string, string]; act: (a: string, v?: string) => [string, string] }[] };
  const start = vi.fn((_kind: string, _offer: { limit: number }, _hooks?: unknown, _resume?: Record<string, number>) => true);
  const missions = { ratings: {}, current: { id: 'courier:1' }, busy: () => false, start, refreshTarget: vi.fn(), expire: vi.fn(), radio: { send: vi.fn() } };
  const courier = new Courier(ctx, { current: { kind, pos: { x: 0, y: 0, z: 0 }, heading: 0 }, vehicles: [], addVehicle: vi.fn() } as unknown as VehicleManager, phone as unknown as Phone, vi.fn(),
    missions as unknown as RoadMissions, () => ({ routeXZ: () => ({ length: 900 }) }) as unknown as RoadGraph, {} as PeopleRenderer, { doors: [] } as unknown as Places);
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
