import { expect, it } from 'vitest';
import { cabinCount, cabinSeat, CabinLoad, RIDER_HALF, rideFill, rideSlots } from '../../src/transit/cabinSeats';
import { rideSeats, rideSpec, riderSpot } from '../../src/transit/rideCabin';
import { ARTIC_JOINT, ARTIC_REAR_MID, rearRider, roadSeat } from '../../src/transit/roadSeat';
import { coachSeats, coachStands } from '../../src/vehicles/ultra/coach';
import { COACHES, COACH_PARTS, type CoachKind } from '../../src/vehicles/ultra/coachTypes';

it('špička přidá i stojící, počet se liší mezi spoji', () => {
  expect(cabinCount(12, 8, 96)).toBeGreaterThan(cabinCount(12, 3, 96));
  expect(cabinCount(12, 8, 0)).toBeLessThan(cabinCount(12, 8, 96));
  for (let i = 0; i < 6; i++) {
    const seat = cabinSeat(12, i, 96);
    expect(Math.abs(seat.z)).toBeLessThanOrEqual(4);
    expect(seat.standing).toBe(i >= 3);
  }
});

it('nástup ovlivní jen daný spoj, na dalších zastávkách se údaj vrací k modelu', () => {
  const load = new CabinLoad(), car = {};
  load.change(car, 4, 1);
  load.change(car, 4, 1);
  expect(load.delta({}, 4)).toBe(0);
  expect(load.delta(car, 4)).toBe(2);
  expect(load.delta(car, 5)).toBe(1);
  load.change(car, 5, -1);
  expect(load.delta(car, 5)).toBe(0);
});

it('za hranicí 40 m uvolní instance a při pohybu stejného vozu je neregeneruje', async () => {
  const { CabinPeople } = await import('../../src/transit/CabinPeople');
  const { Object3D, Vector3 } = await import('three');
  const mesh = new Object3D();
  const car = { mesh, kind: 'bus', partLen: 12, next: 1 } as import('../../src/transit/Transit').Car;
  let added = 0, removed = 0, moves = 0;
  const renderer = { add: () => added++, remove: () => removed++, setSeatLegs() {}, setTransform: () => moves++ };
  const cabins = new CabinPeople(renderer as unknown as import('../../src/people/PeopleRenderer').PeopleRenderer);
  const load = new CabinLoad(), camera = new Vector3();
  mesh.userData.detailedBody = true;
  const update = (crowd = false) => cabins.update([car], camera, 8, {temp: 18}, load, crowd);
  update();
  const n = added;
  expect(n).toBeGreaterThan(0);
  mesh.position.x = 12; update();
  expect(added).toBe(n);
  expect(moves).toBe(2 * n);
  camera.y = 42; update();
  expect(removed).toBe(n);
  camera.y = 0; update(); update(true);
  expect(removed).toBe(2 * n);
  mesh.userData.detailedBody = false; update();
  expect(added).toBe(removed);
});

it('Ultra: hráčův vůz se pozná i na konci dlouhého vozu, když mají kratší články opodál střed blíž', async () => {
  const { CabinPeople } = await import('../../src/transit/CabinPeople');
  const { Object3D, Vector3 } = await import('three');
  type Car = import('../../src/transit/Transit').Car;
  const inside = new Set<unknown>(), all = new Set<unknown>();
  let id = 0;
  const people = { add: () => id++, remove() {}, setTransform() {}, setGrip() {}, setCrewSeat() {}, setCabin: (n: number, _light: number, mine: boolean) => { all.add(n); if (mine) inside.add(n); } };
  const car = (x: number, z: number, seat: number): Car => {
    const mesh = new Object3D();
    mesh.position.set(x, 0, z);
    mesh.userData.ultraCabin = { seats: 40, stands: 0, light: 0, seatPitch: () => 0, place: (i: number, _s: boolean, out: InstanceType<typeof Vector3>) => { out.set(x, 0, z + seat - i * 0.1); return 0; }, beside: () => 0, driver: () => false, grip: () => null };
    return { mesh, kind: 'tram', partLen: 12, next: 1, dwell: 0, s: 0, line: { route: {}, variant: { headwaySec: 300 }, track: { length: 100 } } } as unknown as Car;
  };
  // hráč sedí 9 m od středu svého vozu, středy čtyř sousedních jsou blíž
  const cars = [car(0, 9, -9), car(3.5, 0, 9), car(3.5, 4, 9), car(3.5, -4, 9), car(-3.5, 2, 9)], camera = new Vector3(0, 1.2, 0);
  new CabinPeople(people as unknown as import('../../src/people/PeopleRenderer').PeopleRenderer).update(cars, camera, 8, { temp: 18 }, new CabinLoad(), false);
  expect(inside.size).toBeGreaterThan(5);
  expect(inside.size).toBeLessThan(all.size);
});

const ride = { hour: 8, weekend: false, headway: 480, night: false, along: 0.5, seed: 48 };
it('Ultra: ve špičce lidé i stojí, přes poledne je většina sedadel volná až poloviční, v noci skoro nikdo', () => {
  expect(rideFill({ ...ride, headway: 240, hour: 7 })).toBeGreaterThan(1.2);
  const noon = rideFill({ ...ride, hour: 11 });
  expect(noon).toBeGreaterThan(0.35);
  expect(noon).toBeLessThan(0.75);
  expect(rideFill({ ...ride, hour: 3 })).toBeLessThan(0.1);
  // řidší linka, konečná a víkendové ráno vozí méně lidí, noční linka víc než denní spoj v noci
  expect(rideFill({ ...ride, headway: 1800 })).toBeLessThan(rideFill(ride));
  expect(rideFill({ ...ride, along: 0.01 })).toBeLessThan(rideFill(ride) / 2);
  expect(rideFill({ ...ride, weekend: true })).toBeLessThan(rideFill(ride) / 2);
  expect(rideFill({ ...ride, hour: 3, night: true, headway: 1800 })).toBeGreaterThan(0.3);
});

it('Ultra: každé místo je v pořadí jednou a většina prvních cestujících sedí', () => {
  const list = rideSlots(40, 20, 12345);
  expect(new Set(list.map((p) => `${p.standing}|${p.slot}`)).size).toBe(60);
  expect(list.slice(0, 20).filter((p) => p.standing).length).toBeLessThan(8);
  expect(rideSlots(40, 20, 12345)).toEqual(list);
});

it('Ultra: lidé se v jednom voze nepřekrývají a nestojí na sedadlech', async () => {
  const { COACHES } = await import('../../src/vehicles/ultra/coachTypes');
  const { coachSeats, coachStands } = await import('../../src/vehicles/ultra/coach');
  for (const [key, c] of Object.entries(COACHES)) {
    const seats = coachSeats(c, true), stands = coachStands(c);
    expect(seats.length, key).toBeGreaterThan(0);
    expect(stands.length, key).toBeGreaterThan(2);
    for (const p of stands) for (const s of seats) if (s.y === c.floor) expect(Math.hypot(p.x - s.x, p.z - s.z), `${key} ${p.x} ${p.z}`).toBeGreaterThan(0.4);
  }
});

it('Ultra: držadla v tramvajích a autobusech nevisí stojícím do hlavy a zůstává jich dost', async () => {
  const { COACHES } = await import('../../src/vehicles/ultra/coachTypes');
  const { coachGrips, coachStands } = await import('../../src/vehicles/ultra/coach');
  for (const [key, c] of Object.entries(COACHES)) {
    const grips = coachGrips(c);
    for (const p of coachStands(c)) for (const g of grips) expect(Math.hypot(p.x - g.x, p.z - g.z), `${key} ${p.x} ${p.z}`).toBeGreaterThan(0.33);
    if (c.look === 'wood' || c.deck) expect(grips, key).toHaveLength(0);
    else expect(grips.length / c.half, key).toBeGreaterThan(1.2);
  }
});

it('sedící kopíruje sklon svého článku i po změně sklonu ve svahu', async () => {
  const { cabinOf } = await import('../../src/transit/UltraTransit');
  const { COACHES } = await import('../../src/vehicles/ultra/coachTypes');
  const { Matrix4, Vector3, Euler } = await import('three');
  const key = 'short-0', parts = [0, 1].map(() => ({ key, spec: COACHES[key], matrix: new Matrix4() }));
  const cabin = cabinOf(parts);
  expect(cabin.seats).toBeGreaterThan(1);
  for (const pitch of [-0.09, 0.09, 0]) {
    parts[1].matrix.makeRotationFromEuler(new Euler(pitch, 1.2, 0, 'YXZ'));
    const slot = cabin.seats - 1, a = new Vector3(), b = new Vector3();
    expect(cabin.seatPitch(0)).toBeCloseTo(0, 7);
    expect(cabin.seatPitch(slot)).toBeCloseTo(pitch, 7);
    cabin.place(slot, false, a);
    const yaw = cabin.place(slot, false, b, 0.04);
    const normal = new Vector3(0, 1, 0).applyEuler(new Euler(cabin.seatPitch(slot), yaw, 0, 'YXZ'));
    expect(b.sub(a).distanceTo(normal.multiplyScalar(0.04))).toBeLessThan(1e-7);
  }
});

/** místo leží celé v některém článku (ne v měchu) a uvnitř boků */
const inBody = (p: { x: number; z: number }, w: number, bodies: readonly { z0: number; z1: number }[]) =>
  Math.abs(p.x) + RIDER_HALF <= w / 2 && bodies.some((b) => p.z >= b.z0 + RIDER_HALF - 1e-9 && p.z <= b.z1 - RIDER_HALF + 1e-9);

it.each([['modern', 30.8], ['kt8', 30.3], ['short', 14], ['bus', 12], ['busLong', 17.8], ['trolley', 17.8]] as const)(
  '%s: každé místo nízké a střední kvality je uvnitř článku, zvenku i ve voze s hráčem', (kind, length) => {
    const s = rideSpec(kind), joints = s.sections.length > 1 ? s.sections : [];
    for (let seed = 0; seed < 97; seed++) for (let i = 0; i < 12; i++) expect(inBody(cabinSeat(length, i, seed, joints), s.w, s.sections)).toBe(true);
    for (const seat of rideSeats(s)) for (const standing of [false, true]) expect(inBody(riderSpot(s, seat, standing), s.w, s.sections)).toBe(true);
  });

it.each(['modern', 'kt8', 'short', 'bus', 'busPid', 'busLong', 'trolley'] as CoachKind[])('%s: každé místo Ultry je uvnitř svého článku', (kind) => {
  for (const { key } of COACH_PARTS[kind]) {
    const c = COACHES[key];
    for (const p of [...coachSeats(c, true), ...coachStands(c)]) expect(inBody(p, c.w, [{ z0: -c.half, z1: c.half }])).toBe(true);
  }
});

it('v ohnutém autobusu jde cestující za kloubem se zadním článkem', () => {
  const seat = roadSeat(true), out = { x: 0, y: 0, z: 0 };
  Object.assign(seat.sections[1], { x: 10, y: 5, z: 20, h: Math.PI / 2, pitch: 0 });
  expect(rearRider(seat, 0.75, 0.42, ARTIC_REAR_MID, out)).toBe(Math.PI / 2);
  expect(out.x).toBeCloseTo(10);
  expect(out.y).toBeCloseTo(5.42);
  expect(out.z).toBeCloseTo(19.25);
  expect(rearRider(seat, 0.75, 0.42, ARTIC_JOINT + 1, out)).toBeNull();
  expect(rearRider(roadSeat(true, true), 0.75, 0.42, ARTIC_REAR_MID, out)).toBeNull();
});
