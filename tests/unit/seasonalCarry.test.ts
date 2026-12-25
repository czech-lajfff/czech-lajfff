import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { seasonalCarry, type Carried } from '../../src/city/seasonalCarry';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson } from '../../src/people/generator';
import { STATE, type PersonState } from '../../src/people/rig';

const share = (day: { y: number; m: number; d: number }, hour: number, o: { market?: boolean; local?: boolean; kind?: 'adult' | 'child' | 'senior'; female?: boolean } = {}, what: Carried = 'gift') => {
  let n = 0;
  for (let i = 0; i < 4000; i++) if (seasonalCarry({ seed: i * 7919, kind: o.kind ?? 'adult', female: o.female ?? false }, 'everyday', { day, hour, market: o.market ?? false, local: o.local ?? true }) === what) n++;
  return n / 4000;
};

describe('sezónní věci v ruce', () => {
  it('tašky s dárky jen v adventu a přes den, na trzích častěji', () => {
    expect(share({ y: 2026, m: 12, d: 12 }, 15)).toBeCloseTo(0.1, 1);
    expect(share({ y: 2026, m: 12, d: 12 }, 15, { market: true })).toBeGreaterThan(0.16);
    expect(share({ y: 2026, m: 12, d: 24 }, 16)).toBe(0);
    expect(share({ y: 2026, m: 12, d: 25 }, 15)).toBe(0);
    expect(share({ y: 2026, m: 11, d: 28 }, 15)).toBe(0);
    expect(share({ y: 2026, m: 12, d: 12 }, 15, { kind: 'child' })).toBe(0);
  });
  it('pomlázka jen na Velikonoční pondělí dopoledne a jen u místních chlapců a mužů', () => {
    const monday = { y: 2026, m: 4, d: 6 };
    expect(share(monday, 10, {}, 'willow')).toBeGreaterThan(0.09);
    expect(share(monday, 10, { kind: 'child' }, 'willow')).toBeGreaterThan(0.3);
    expect(share(monday, 10, { female: true }, 'willow')).toBe(0);
    expect(share(monday, 10, { local: false }, 'willow')).toBe(0);
    expect(share(monday, 15, {}, 'willow')).toBe(0);
    expect(share({ y: 2026, m: 4, d: 5 }, 10, {}, 'willow')).toBe(0);
  });
  it('kdo vede psa, nenese nic', () => {
    for (const day of [{ y: 2026, m: 12, d: 12 }, { y: 2026, m: 4, d: 6 }]) for (let i = 0; i < 2000; i++)
      expect(seasonalCarry({ seed: i * 7919, kind: 'adult', female: false }, 'everyday', { day, hour: 11, market: true, local: true, dog: true })).toBeNull();
  });
  it('visí u volné ruky, při běhu a v sedě zmizí', () => {
    const people = new PeopleRenderer({ capacity: 16 }), r = new PedRender(people, 8), cam = { x: 0, y: 2, z: 5 }, m = new THREE.Matrix4(), at = new THREE.Vector3();
    const ped = (seed: number, x: number, extra: Partial<PedPose> = {}): PedPose => ({ seed, x, y: 0, z: 0, h: 0, state: STATE.WALK as PersonState, umbrella: false, umbrellaColor: 0, carried: 'gift', look: generatePerson(seed, { temp: 2, month: 12 }, 'adult'), draw: null, ...extra });
    const a = ped(2, 0), b = ped(4, 3, { umbrella: true }), c = ped(6, 6, { state: STATE.SIT });
    r.write([a, b, c], true, 0.016, cam);
    expect(r.carried.count).toBe(2);
    r.carried.getMatrixAt(0, m); at.setFromMatrixPosition(m);
    // pravá ruka je při h = 0 na straně −x, taška visí nad zemí
    expect(at.x).toBeLessThan(-0.15); expect(at.y).toBeGreaterThan(0.55); expect(at.y).toBeLessThan(1);
    r.carried.geometry.computeBoundingBox();
    expect(at.y + r.carried.geometry.boundingBox!.min.y * 1.05).toBeGreaterThan(0.05);
    expect(r.carried.geometry.getAttribute('position').count / 3).toBeLessThan(120);
    // s deštníkem v pravé nese v levé
    r.carried.getMatrixAt(1, m); at.setFromMatrixPosition(m);
    expect(at.x).toBeGreaterThan(3.15);
    r.write([ped(2, 0, { carried: 'willow' })], false, 0.016, cam);
    expect(r.carried.count).toBe(1);
    r.write([], false, 0.016, cam);
    expect(r.carried.visible).toBe(false);
  });
  it('koho rozplynula kamera, tomu věc ani berla v ruce nezůstanou viset', () => {
    const people = new PeopleRenderer({ capacity: 16 }), r = new PedRender(people, 8), cam = { x: 0, y: 2, z: 5 };
    const look = generatePerson(2, { temp: 2, month: 12 }, 'adult');
    const list: PedPose[] = [
      { seed: 2, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK as PersonState, umbrella: false, umbrellaColor: 0, carried: 'gift', look, draw: null },
      { seed: 3, x: 2, y: 0, z: 0, h: 0, state: STATE.WALK as PersonState, umbrella: false, umbrellaColor: 0, look: { ...look, wear: { ...look.wear!, costume: 'mikulas' } }, draw: null },
    ];
    const write = (near: number) => { for (const p of list) if (p.draw) people.slots.near[p.draw.id] = near; r.write(list, false, 0.016, cam); return [r.carried.count, r.crosiers.count]; };
    expect(write(1)).toEqual([1, 1]);
    expect(write(0.2)).toEqual([0, 0]);
    expect(write(1)).toEqual([1, 1]);
  });
});
