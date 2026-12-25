import { describe, expect, it } from 'vitest';
import { signOnStance, type StanceProbe } from './signOnStance';

type P = { x: number; z: number };
/** svět s domy jako obdélníky [x0, z0, x1, z1] */
const world = (...houses: [number, number, number, number][]): StanceProbe => {
  const blocked = (p: P, r = 0) => houses.some(([a, b, c, d]) => p.x > a - r && p.x < c + r && p.z > b - r && p.z < d + r);
  return { stands: p => !blocked(p, 0.4), clear: (a, b) => Array.from({ length: 101 }, (_, i) => i / 100).every(f => !blocked({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f })) };
};
const ahead = (s: { x: number; z: number }, yaw: number, m: number) => ({ x: s.x + Math.sin(yaw) * m, z: s.z + Math.cos(yaw) * m });
const off = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('postoj po nástupu do služby', () => {
  it('ve volném prostoru nechá hráče stát a otočí ho k vozu', () => {
    expect(signOnStance({ x: 0, z: 0 }, { x: 20, z: 0 }, world())).toEqual({ x: 0, z: 0, yaw: Math.PI / 2, view: Math.PI / 2 + 0.24 });
  });

  it('u zdi najde místo, kde je za zády volno pro kameru', () => {
    // Dveře ve zdi na z = 0, dům je pod nimi a vůz stojí kolmo před domem: za zády u dveří je zeď.
    const w = world([-30, -20, 30, 0]), s = signOnStance({ x: 0, z: 0.6 }, { x: 0, z: 25 }, w)!;
    expect(w.clear(s, ahead(s, s.view, -6.5), true)).toBe(true);
    expect(w.clear(s, ahead(s, s.yaw, 10), true)).toBe(true);
    expect(Math.hypot(s.x, s.z - 0.6)).toBeLessThanOrEqual(10.01);
  });

  it('když je vůz za domem, vyjde hráč až k němu a vidí ho', () => {
    const w = world([-30, -20, 30, 0]), van = { x: 0, z: -30 }, s = signOnStance({ x: 0, z: 0.6 }, van, w)!;
    const away = Math.hypot(s.x - van.x, s.z - van.z);
    expect(away).toBeGreaterThanOrEqual(6);
    expect(away).toBeLessThanOrEqual(13);
    expect(w.clear(s, van, true)).toBe(true);
    expect(w.clear(s, ahead(s, s.view, -6.5), true)).toBe(true);
  });

  it('když se na vůz nedá dohlédnout odnikud, stojí čelem do volna', () => {
    const w = world([-30, -20, 30, 0]), s = signOnStance({ x: 0, z: 0.6 }, { x: 0, z: -10 }, w)!;
    expect(w.clear(s, ahead(s, s.yaw, 12), true)).toBe(true);
    expect(w.clear(s, ahead(s, s.view, -6.5), true)).toBe(true);
  });

  it('raději popojde, než aby vůz neviděl', () => {
    // Roh domu zakrývá vůz ode dveří, o pár metrů dál už je vidět.
    const w = world([4, -30, 30, 0]), from = { x: 0, z: -8 }, van = { x: 20, z: 12 }, s = signOnStance(from, van, w)!;
    expect(w.clear(from, van, true)).toBe(false);
    expect(w.clear(s, { x: 17, z: 11 }, true)).toBe(true);
    expect(off(s.yaw, Math.atan2(van.x - s.x, van.z - s.z))).toBeLessThan(0.01);
  });

  it('od vchodu, který v datech leží uvnitř domu, vyjde ven', () => {
    // Zevnitř domu kolize zdi nehlásí, proto jsou odtud všechny paprsky volné.
    const w = world([-30, -20, 30, 0]), inside = { x: 0, z: -3 }, van = { x: 0, z: 15 };
    const s = signOnStance(inside, van, { ...w, clear: (a, b, eye) => !w.stands(a, a) || w.clear(a, b, eye) })!;
    expect(w.stands(s, s)).toBe(true);
    expect(w.clear(s, van, true)).toBe(true);
    expect(w.clear(s, ahead(s, s.view, -6.5), true)).toBe(true);
  });

  it('v těsném dvoře bez výhledu na vůz nic nemění', () => {
    const yard = world([-9, -9, 9, -2], [-9, 2, 9, 9], [-9, -9, -2, 9], [2, -9, 9, 9], [80, -30, 140, 30]);
    expect(signOnStance({ x: 0, z: 0 }, { x: 110, z: 0 }, yard)).toBeNull();
  });

  it('nestaví hráče do vozu', () => {
    const s = signOnStance({ x: 0, z: 0 }, { x: 2, z: 0 }, world())!;
    expect(Math.hypot(s.x - 2, s.z)).toBeGreaterThanOrEqual(4);
    expect(off(s.yaw, Math.atan2(2 - s.x, -s.z))).toBeLessThan(0.01);
  });
});
