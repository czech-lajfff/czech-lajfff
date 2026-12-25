import { expect, it } from 'vitest';
import { PRICES, readOwnCar } from '../../src/vehicles/ownCar';
import { parkingDue, blueZone } from '../../src/vehicles/ownParking';
import { PASSENGER_BODIES } from '../../src/vehicles/carSpecs';
import { toLocal } from '../../src/geo/proj';
import { sanitizeSave } from '../../src/save/Save';

it('migrace zachová peněženku, ale nevytvoří vůz', () => {
  const s = sanitizeSave({ v: 4, money: -42 }, { pos: [0,0], money: 1500, heading: 0 });
  expect(s?.money).toBe(-42);
  expect(s?.ownCar).toBeUndefined();
});
it('přijímá jen civilní karoserii a polohu uvnitř mapy', () => {
  const car = { body: 'van', x: 10, y: 0, z: 42, h: 1, ticket: false };
  expect(readOwnCar(car)).toEqual(car);
  for (const change of [{ body: 'police' }, { body: 'toString' }, { x: Infinity }, { z: 50000 }])
    expect(readOwnCar({ ...car, ...change })).toBeUndefined();
});
it('kontroluje polygon úseku a nikoli celou čtvrť', () => {
  expect(blueZone(...toLocal(50.0884, 14.40560))).toBe(true);
  expect(blueZone(0,0)).toBe(false);
});
it('volné ranní hodiny nečerpají toleranci ani hodinu návštěvníka', () => {
  const h = 3600;
  expect(parkingDue((6-1)*h-180,(8-1)*h,false)).toBe(false);
  expect(parkingDue((6-1)*h-180,(8-1)*h+1,false)).toBe(true);
  expect(parkingDue((5-1)*h+10,(8-1)*h+10,true)).toBe(false);
  expect(parkingDue((5-1)*h+10,(8-1)*h+11,true)).toBe(true);
  expect(parkingDue((23-1)*h,(25-1)*h,true)).toBe(true);
});
it('fialová zóna je v noci volná, i při přechodu přes půlnoc', () => {
  const h = 3600;
  expect(parkingDue((23-1)*h,(32-1)*h,true,'mixed')).toBe(false);
  expect(parkingDue((23-1)*h,(32-1)*h+1,true,'mixed')).toBe(true);
});
it('ceník má právě šest nabídek pro civilní karoserie', () => {
  // Nabídka bazaru je podmnožinou civilních karoserií; další modely mohou jezdit jen v provozu.
  const civilBodies = [...PASSENGER_BODIES.map(([body]) => body), 'van'];
  for (const body of Object.keys(PRICES)) expect(civilBodies).toContain(body);
  expect(PRICES).toEqual({ hatchback: 100000, estate: 115000, sedan: 155000, van: 190000, suv: 250000, coupe: 299900 });
});

it.each(['2026-03-29', '2026-10-25'])('čas lístku přes změnu hodin %s a uložení', date => {
  const start = Date.parse(date + 'T00:55:00Z') / 1000;
  const car = { body: 'van', x: 10, y: 0, z: 42, h: 1, ticket: true, sinceAbs: start };
  const saved = readOwnCar(JSON.parse(JSON.stringify(car)))!;
  expect(parkingDue(saved.sinceAbs!, start + 3600, true)).toBe(false);
  expect(parkingDue(saved.sinceAbs!, start + 3601, true)).toBe(true);
  expect(parkingDue(start, start + 3601, true, 'mixed')).toBe(false);
});
it('staré podzimní 02:30 převede na pozdější výskyt', () => {
  const local = Date.UTC(2026, 9, 25, 2, 30) / 1000;
  expect(readOwnCar({ body: 'van', x: 10, y: 0, z: 42, h: 1, since: local })?.sinceAbs).toBe(local - 3600);
});
