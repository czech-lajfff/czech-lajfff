import { expect, it } from 'vitest';
import { readCourierRun, shiftRun, type CourierRun } from './courierRun';
import { sanitizeJobs } from './jobs';

const stop = { x: 120, z: -40, street: 'Vodičkova', number: '12/699', bags: 3, limit: 2400, base: 90, age: 65.5, ambientC: 4,
  window: { from: 1_798_000_000, to: 1_798_001_800, service: 300 } };
const run: CourierRun = { groceries: true, basket: false, realistic: true, shop: { x: 5, z: 6, kind: 'shop' }, loaded: true, done: 1,
  clock: 812.5, prep: 180, at: 1_797_999_000, stops: [stop, { ...stop, x: 300 }], vehicle: { kind: 'van', x: 118, y: 12.5, z: -30, h: 1.2 } };

it('dávka přežije uložení i s okny a dodávkou, starší save ji nemá', () => {
  expect(sanitizeJobs(JSON.parse(JSON.stringify({ courierRun: run }))).courierRun).toEqual(run);
  expect(sanitizeJobs({})).not.toHaveProperty('courierRun');
});

it('nárazy a škoda přežijí uložení, neplatný záznam škody dávku zahodí', () => {
  const loss = { roughEvents: 1, impacts: 2, redLights: 0, vehicleDamage: 340.5, propertyDamage: 0 };
  expect(readCourierRun(JSON.parse(JSON.stringify({ ...run, loss })))).toEqual({ ...run, loss });
  for (const bad of [null, {}, { ...loss, impacts: -1 }, { ...loss, roughEvents: 0.5 }, { ...loss, vehicleDamage: 'nic' }])
    expect(readCourierRun({ ...run, loss: bad })).toBeUndefined();
});

it('poškozená dávka se zahodí celá', () => {
  for (const bad of [{ stops: [] }, { stops: [stop, { ...stop, x: 1e9 }] }, { stops: [{ ...stop, base: 1e6 }] }, { stops: [{ ...stop, window: { from: 5, to: 1, service: 1 } }] },
    { clock: -1 }, { shop: null }, { loaded: false }, { vehicle: undefined }, { vehicle: { ...run.vehicle, kind: 'plane' } }, { at: NaN }])
    expect(readCourierRun({ ...run, ...bad })).toBeUndefined();
  // jídlo pěšky vozidlo nepotřebuje
  expect(readCourierRun({ ...run, groceries: false, vehicle: undefined })).toBeDefined();
});

it('doba mimo simulaci okna posune, hodiny zakázky ne', () => {
  const later = shiftRun(run, run.at + 7200);
  expect(later.stops[0].window).toEqual({ ...stop.window, from: stop.window.from + 7200, to: stop.window.to + 7200 });
  expect(later.clock).toBe(run.clock);
  expect(run.stops[0].window).toEqual(stop.window);
});

it('tašku v ruce obnoví jen u převzatého nákupu z dodávky', () => {
  const carrying = { ...run, carrying: true };
  expect(readCourierRun(carrying)).toEqual(carrying);
  expect(readCourierRun({ ...carrying, groceries: false })).not.toHaveProperty('carrying');
  expect(readCourierRun({ ...carrying, done: 0, loaded: false })).not.toHaveProperty('carrying');
});

it('nečitelný rozvoz oznámí jako přerušený a zachová starou stopu, pokud ji má', () => {
  const courierRun = { ...run, stops: [] };
  expect(sanitizeJobs({ courierRun }).interrupted?.kind).toBe('courier');
  const interrupted = { kind: 'courier', id: 'courier:7', step: 2 };
  expect(sanitizeJobs({ courierRun, interrupted }).interrupted).toEqual(interrupted);
});
