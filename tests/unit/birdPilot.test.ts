import { describe, expect, it } from 'vitest';
import { createBird, stallSpeed } from '../../src/birds/flight';
import { birdInside, birdNear, MIN_NEAR, canSit, CEILING, CLEARANCE, control, fly, perchSpot, sit, takeOff, type BirdGround } from '../../src/birds/pilot';
import { BIRDS } from '../../src/birds/species';
import { containsBody, type Footprint } from '../../src/world/buildingContainment';

const still = { x: 0, y: 0, z: 0 }, idle = { pitch: 0, turn: 0, flap: 0, fold: 0, hover: false };
const bounds = { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 };
const flat: BirdGround = { surface: () => 0, water: () => false, wall: (x, z) => ({ x, z, hit: false, nx: 0, nz: 0 }) };
/** dům: stěna v z = 50 od jihu, do výšky 30 m */
const house: BirdGround = { ...flat, wall: (x, z, r, y) => (y < 30 && z > 50 - r ? { x, z: 50 - r, hit: true, nx: 0, nz: -1 } : { x, z, hit: false, nx: 0, nz: 0 }) };

describe('náraz', () => {
  it.each(Object.values(BIRDS))('$id stěnou neproletí ani ve střemhlavém letu', (s) => {
    const b = createBird(s, { x: 0, y: 10, z: 0 }, 0, 80);
    for (let i = 0; i < 120; i++) { fly(s, b, idle, still, 1 / 60, house, bounds); expect(b.pos.z).toBeLessThanOrEqual(49.5 + 1e-6); }
  });
  it('do země se nepropadne', () => {
    const b = createBird(BIRDS.peregrine, { x: 0, y: 20, z: 0 }, 0, 30);
    for (let i = 0; i < 600; i++) { fly(BIRDS.peregrine, b, { ...idle, pitch: -1, flap: 1 }, still, 1 / 60, flat, bounds); expect(b.pos.y).toBeGreaterThanOrEqual(CLEARANCE - 1e-9); }
  });
  it('nad strop nevystoupá a z města nevyletí', () => {
    const b = createBird(BIRDS.kestrel, { x: 990, y: CEILING - 1, z: 0 }, Math.PI / 2);
    for (let i = 0; i < 600; i++) fly(BIRDS.kestrel, b, { ...idle, pitch: 1, flap: 1 }, still, 1 / 60, flat, bounds);
    expect(b.pos.y).toBeLessThanOrEqual(CEILING + 1);
    expect(b.pos.x).toBeLessThanOrEqual(1002);
  });
});

describe('usednutí a vzlet', () => {
  it('sokol a poštolka usednou pomalu nízko nad zemí, rorýs ne', () => {
    for (const s of Object.values(BIRDS)) {
      const b = createBird(s, { x: 0, y: 2, z: 0 }, 0, stallSpeed(s));
      expect(perchSpot(s, b, flat)).toEqual(canSit(s) ? { x: 0, y: 0, z: 0 } : null);
    }
    expect(canSit(BIRDS.swift)).toBe(false);
  });
  it('rychle, vysoko ani na vodě se usednout nedá', () => {
    const s = BIRDS.kestrel;
    expect(perchSpot(s, createBird(s, { x: 0, y: 2, z: 0 }, 0, 40), flat)).toBeNull();
    expect(perchSpot(s, createBird(s, { x: 0, y: 20, z: 0 }, 0, 6), flat)).toBeNull();
    expect(perchSpot(s, createBird(s, { x: 0, y: 2, z: 0 }, 0, 6), { ...flat, water: () => true })).toBeNull();
  });
  it('po vzletu se sedícího ptáka zase letí', () => {
    const s = BIRDS.peregrine, b = createBird(s, { x: 0, y: 5, z: 0 });
    sit(b, { x: 0, y: 3, z: 0 });
    expect(b.pos.y).toBeCloseTo(3 + CLEARANCE, 6);
    takeOff(s, b, 0);
    for (let i = 0; i < 180; i++) fly(s, b, { ...idle, flap: 1 }, still, 1 / 60, { ...flat, surface: () => 3 }, bounds);
    expect(b.pos.z).toBeGreaterThan(15);
    expect(b.pos.y).toBeGreaterThan(3.5);
  });
});

it('na zábradlí se sedá na horní hranu, i šikmou a nad vodou', () => {
  const s = BIRDS.peregrine, rail = { ax: -5, az: 1, bx: 5, bz: 1, top: 6, topB: 8 };
  const bridge: BirdGround = { ...flat, water: () => true, edges: () => [rail] };
  const b = createBird(s, { x: 0, y: 8, z: 0.2 }, 0, 8);
  const spot = perchSpot(s, b, bridge)!;
  expect(spot).toEqual({ x: 0, y: 7, z: 1 });
  sit(b, spot);
  expect(b.pos).toEqual({ x: 0, y: 7 + CLEARANCE, z: 1 });
  expect(perchSpot(s, createBird(s, { x: 0, y: 8, z: 4 }, 0, 8), bridge)).toBeNull();
  expect(perchSpot(s, createBird(s, { x: 0, y: 8, z: 0.2 }, 0, 8), { ...bridge, edges: () => [{ ...rail, temporary: true }] })).toBeNull();
});

it('hrana pod výše položeným povrchem v cíli se přeskočí', () => {
  const s = BIRDS.peregrine, buried = { ax: -5, az: 1, bx: 5, bz: 1, top: 7 }, free = { ax: -5, az: -1, bx: 5, bz: -1, top: 7 };
  const slope = (edges: typeof buried[]): BirdGround => ({ ...flat, surface: (_x, z) => (z > 0.5 ? 8 : 0), edges: () => edges });
  const b = createBird(s, { x: 0, y: 8, z: 0.2 }, 0, 8);
  expect(perchSpot(s, b, slope([buried]))).toBeNull();
  expect(perchSpot(s, b, slope([buried, free]))).toEqual({ x: 0, y: 7, z: -1 });
});

it('pod střechu nad korunou zdi se nevlétne', () => {
  const s = BIRDS.peregrine, house: BirdGround = { ...flat, inside: (x, _z, y) => x > 5 && y < 30 };
  const b = createBird(s, { x: 0, y: 12, z: 0 }, Math.PI / 2, 20);
  for (let i = 0; i < 120; i++) {
    fly(s, b, { pitch: 0, turn: 0, flap: 0, fold: 0, hover: false }, { x: 0, y: 0, z: 0 }, 1 / 60, house, bounds);
    expect(house.inside!(b.pos.x, b.pos.z, b.pos.y)).toBe(false);
  }
  expect(b.vel.x).toBeLessThan(0);
});

it('uvnitř domu: průchodem se proletí, pod šikmou střechu ne', () => {
  const rec = { p: [0, 0, 10, 0, 10, 10, 0, 10], h: 12 };
  const house = { info: { rec, base: 0, top: 12 }, bottom: -3, cuts: new Map([[[5, -1, 5, 11], 1.6]]) } as unknown as Footprint;
  const roof = (x: number) => 8 + 4 * (1 - Math.abs(x - 5) / 5);
  const at = (x: number, y: number) => birdInside(y, roof(x), (feet, body) => containsBody(house, x, 5, feet, () => 0, body));
  // průchod s korunou ve 3 m: pták ve výšce 2,5 m se vejde, postava 1,8 m od téže výšky ne
  expect(at(5, 2.5)).toBe(false);
  expect(containsBody(house, 5, 5, 2.5, () => 0)).toBe(true);
  expect(at(2, 2.5)).toBe(true);
  // pod svahem střechy uvnitř, nad ním (i pod hřebenem) venku
  expect(at(1, 8.5)).toBe(true);
  expect(at(1, 9)).toBe(false);
});

it('ořez kamery ptáka neuřízne ani u překážky', () => {
  // volný pohled: ořez se přiblíží jen, když je potřeba
  expect(birdNear(1, 1.5, false)).toEqual({ near: 1, shown: true });
  expect(birdNear(1, 0.64, false)).toEqual({ near: 0.64, shown: true });
  expect(birdNear(0.3, 2, false)).toEqual({ near: 0.3, shown: true });
  // nulový volný úsek: kamera 0,3 m nad rorýsem s obalem 0,22 m
  expect(birdNear(1, 0.3 - 0.22, false)).toEqual({ near: 0.3, shown: false });
  expect(birdNear(1, MIN_NEAR, false)).toEqual({ near: MIN_NEAR, shown: true });
  expect(birdNear(1, 2, true).shown).toBe(false);
});

it('tažení drží výchylku a sama se vrací', () => {
  const stick = { x: 0, y: 0 }, none = { up: 0, down: 0, left: 0, right: 0, flap: false, fold: false, hover: false };
  expect(control(stick, { x: 100, y: -100 }, none, 1 / 60)).toMatchObject({ turn: 0.6, pitch: 0.6 });
  for (let i = 0; i < 180; i++) control(stick, { x: 0, y: 0 }, none, 1 / 60);
  expect(Math.abs(stick.x)).toBeLessThan(0.01);
  expect(control(stick, { x: 0, y: 0 }, { ...none, up: 1, right: 1 }, 1 / 60)).toHaveProperty('turn', 1);
});
