// Propadlá zásilka není doručená: předání, zrušení a hodnocení se počítají zvlášť (#255).
import { expect, it, vi } from 'vitest';
import { Courier } from '../../src/activities/Courier';
import type { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { setLanguage } from '../../src/i18n';
import type { Mission } from '../../src/missions/MissionRunner';
import { cleanDrive, recordRating, settleRating, type RatingBook } from '../../src/missions/rating';
import type { OrderHooks, RoadMissions } from '../../src/missions/RoadMissions';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import type { RoadGraph } from '../../src/roads/RoadGraph';
import { courierStats } from '../../src/save/courierStats';
import { sanitizeJobs } from '../../src/save/jobs';
import type { Phone } from '../../src/ui/Phone';
import { phoneCareer } from '../../src/ui/phoneCareer';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

/** Dávka tří nákupů dodávkou; zastávka buď propadne ve skutečném kroku kurýra, nebo se předá včas. */
function run() {
  const time = { abs: 1e9, seconds: 50_400, hours: 14, today: { wd: 3 }, day: 1 }, earn = vi.fn();
  const ctx = {
    scene: { add: vi.fn() }, outdoors: true, canTravel: true, player: { mode: 'vehicle', pos: { x: 0, y: 0, z: 0 }, avatar: { setCarry: vi.fn() } },
    weather: { enabled: false, p: { rain: 0, snow: 0 }, temp: 15, seed: 7 }, time, collision: { groundAt: () => ({ y: 0 }), feetAt: () => 0 }, terrain: { heightAt: () => 0 },
    hud: { notify: vi.fn() }, economy: { earn }, audio: { coin: vi.fn() },
  } as unknown as GameCtx;
  const phone = { extraApps: [] as { open: () => [string, string] }[] }, ratings: RatingBook = {};
  let hooks!: OrderHooks;
  const missions = { ratings, current: { id: 'courier:1' }, busy: () => false, start: (_k: string, _s: unknown, h: OrderHooks) => { hooks = h; return true; }, refreshTarget: vi.fn(), expire: vi.fn(), radio: { send: vi.fn() } };
  const courier = new Courier(ctx, { current: { kind: 'van', pos: { x: 0, y: 0, z: 0 }, heading: 0 }, vehicles: [] } as unknown as VehicleManager, phone as unknown as Phone, vi.fn(),
    missions as unknown as RoadMissions, () => ({ routeXZ: () => ({ length: 900 }) }) as unknown as RoadGraph, {} as PeopleRenderer, { doors: [], settled: () => true } as unknown as Places);
  const place = (x: number, z: number, label: string) => ({ x, z, label });
  courier.accept({ id: 5, shop: place(100, 0, 'Výdej'), drop: place(600, 0, 'A'), extra: [place(900, 500, 'B'), place(-800, 200, 'C')], groceries: true, basket: false });
  const inner = courier as unknown as { result: unknown };
  let step = 1;
  const mission = (extra: Partial<Mission> = {}) => ({ id: 'courier:1', kind: 'courier', state: 'active', clock: 0, step, ...cleanDrive(), ...extra }) as Mission;
  hooks.step(mission());
  const settle = () => {
    const rating = settleRating(hooks.rate!(mission()), cleanDrive()), last = step === 3;
    recordRating(ratings, 'courier', rating);
    step++;
    if (last) hooks.end(mission({ state: 'done', rating }), rating.pay + rating.tip); else hooks.step(mission({ rating }));
  };
  return {
    courier, ratings, earn, hooks, mission, screen: () => phone.extraApps[0].open()[1],
    expire() { courier.order!.window!.to = time.abs - 301; expect(hooks.confirm!(mission(), 0)).toBe(true); settle(); },
    deliver() { inner.result = { stars: 5, reward: 120, tip: 20, late: false }; settle(); },
  };
}

it('propadlá první zastávka je zrušená, ne doručená, a hodnocení sníží', () => {
  const { courier, expire, earn, ratings } = run();
  expire();
  expect(courier.stats).toEqual({ deliveries: 0, cancelled: 1, ratingSum: 1, earned: 0, last: { stars: 1, reward: 0 } });
  expect(courier.rating).toBe(1);
  expect(earn).not.toHaveBeenCalled();
  expect(ratings.courier).toMatchObject({ completed: 0, cancelled: 1, stars: 1, pay: 0 });
});

it('směs doručených a propadlých se v historii i v kariéře ukáže zvlášť', () => {
  setLanguage('cs');
  const { courier, deliver, expire, earn, ratings, screen } = run();
  deliver(); expire(); deliver();
  expect(courier.stats).toMatchObject({ deliveries: 2, cancelled: 1, ratingSum: 11, earned: 240 });
  expect(courier.rating).toBe(3.7);
  expect(earn).toHaveBeenCalledTimes(2);
  expect(courier.order).toBeNull();
  expect(screen()).toContain('Doručeno 2');
  expect(screen()).toContain('zrušeno 1');
  const [, career] = phoneCareer(() => ratings).open() as [string, string];
  expect(career).toContain('Směny: 2 · Průměr: 3,7/5 · Zrušeno: 1');
});

it('nevyzvednutá dávka po vypršení zruší všechny zásilky', () => {
  const { courier, hooks, mission } = run();
  hooks.end(mission({ state: 'failed', failure: 'timeout' }), 0);
  expect(courier.stats).toMatchObject({ deliveries: 0, cancelled: 3, ratingSum: 3, earned: 0 });
});

it('starší uložený postup se načte beze změny, nový si zrušené zásilky pamatuje', () => {
  const old = { deliveries: 3, ratingSum: 12, earned: 120, last: { stars: 4, reward: 40 } }, rating = { completed: 3, stars: 12, pay: 100, tips: 20 };
  const jobs = sanitizeJobs({ version: 1, stats: { courier: old }, ratings: { courier: rating } });
  expect(JSON.parse(JSON.stringify(jobs.stats.courier))).toEqual(old);
  expect(Object.keys(jobs.stats.courier)).not.toContain('cancelled');
  expect(jobs.ratings.courier).toEqual(rating);
  const next = sanitizeJobs({ version: 1, stats: { courier: { ...old, cancelled: 2 } }, ratings: { courier: { ...rating, cancelled: 2 } } });
  expect(next.stats.courier.cancelled).toBe(2);
  expect(next.ratings.courier!.cancelled).toBe(2);
  expect(courierStats({ ...old, cancelled: -1 })).toEqual(old);
});
