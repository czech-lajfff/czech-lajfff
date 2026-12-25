import { describe, it, expect } from 'vitest';
import { footSlide, type Sample } from '../dev/gait.mjs';

const FPS = 60, V = 1.4; // chůze 1,4 m/s
const body = (n: number, y = (_t: number) => 0): Sample[] => Array.from({ length: n }, (_, i) => { const t = i / FPS; return { t, x: V * t, y: 1 + y(t), z: 0 }; });

/** ideální chůze: chodidlo stojí v opěrné fázi a ve švihu dožene tělo (perioda kroku 1 s, opora 60 %) */
function idealFoot(n: number, slip = 0): Sample[] {
  const T = 1, stance = 0.6;
  return Array.from({ length: n }, (_, i) => {
    const t = i / FPS, k = Math.floor(t / T), u = (t % T) / T;
    const x0 = V * k * T; // dopad chodidla na začátku kroku
    if (u < stance) return { t, x: x0 + slip * V * u * T, y: 0, z: 0.1 };
    // švih: plynulý rozjezd a dojezd chodidla (smoothstep), zvednutí do 12 cm
    const s = (u - stance) / (1 - stance), e = s * s * (3 - 2 * s);
    const xs = x0 + slip * V * stance * T;
    return { t, x: xs + (x0 + V * T - xs) * e, y: 0.12 * Math.sin(Math.PI * s), z: 0.1 };
  });
}

describe('klouzání chodidel (people.mjs)', () => {
  it('chodidlo stojící v opoře neklouže', () => {
    const r = footSlide(idealFoot(300), body(300));
    expect(r.slide).toBeLessThan(0.05);
    expect(r.bodySpeed).toBeCloseTo(V, 2);
    expect(r.stanceFrac).toBeGreaterThan(0.5);
    expect(r.stanceFrac).toBeLessThan(0.65);
  });

  it('postava bez animace (chodidlo jede s tělem) klouže celou rychlostí', () => {
    const b = body(300);
    const foot = b.map((s) => ({ ...s, y: s.y - 1 }));
    const r = footSlide(foot, b);
    expect(r.slide).toBeCloseTo(1, 3);
    expect(r.stanceFrac).toBeCloseTo(1, 3);
  });

  it('částečný prokluz se projeví poměrem', () => {
    expect(footSlide(idealFoot(300, 0.3), body(300)).slide).toBeCloseTo(0.3, 1);
  });

  it('pohupování těla nahoru a dolů nemění opěrnou fázi (výška vůči tělu)', () => {
    const bob = (t: number) => 0.4 * t; // stoupání do kopce
    const b = body(300, bob);
    const foot = idealFoot(300).map((s, i) => ({ ...s, y: s.y + b[i].y - 1 }));
    expect(footSlide(foot, b).slide).toBeLessThan(0.05);
  });

  it('málo vzorků nebo stojící tělo → nuly bez dělení nulou', () => {
    expect(footSlide([], []).slide).toBe(0);
    const still = Array.from({ length: 10 }, (_, i) => ({ t: i / FPS, x: 0, y: 0, z: 0 }));
    expect(footSlide(still, still)).toMatchObject({ slide: 0, bodySpeed: 0 });
  });
});
