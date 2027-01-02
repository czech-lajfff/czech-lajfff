import { describe, it, expect } from 'vitest';
import { Polyline, pointInRing, ringArea, angleDiff, damp, formatKc, clamp01, lerp, smoothstep, distance2D, wrap } from '../../src/core/util';

describe('geometrické utility', () => {
  it('Polyline: délka, vzorkování a projekce', () => {
    const pl = new Polyline([0, 0, 10, 0, 10, 10]);
    expect(pl.length).toBe(20);
    const [x, z] = pl.sample(15);
    expect(x).toBe(10);
    expect(z).toBe(5);
    expect(pl.project(12, 7).s).toBeCloseTo(17, 6);
    for (let x = -4; x <= 14; x += 0.5) for (let z = -4; z <= 14; z += 0.5) {
      const full = pl.project(x, z), near = pl.projectWithin(x, z, 2);
      if (full.d < 2) expect(near).toEqual(full); else expect(near.d).toBeGreaterThanOrEqual(2);
    }
  });
  it('pointInRing a ringArea', () => {
    const sq = [0, 0, 4, 0, 4, 4, 0, 4];
    expect(pointInRing(2, 2, sq)).toBe(true);
    expect(pointInRing(5, 2, sq)).toBe(false);
    expect(Math.abs(ringArea(sq))).toBe(16);
  });
  it('angleDiff vrací nejkratší úhel', () => {
    expect(angleDiff(Math.PI - 0.1, -Math.PI + 0.1)).toBeCloseTo(0.2, 6);
  });
  it('formatKc', () => {
    expect(formatKc(1200).replace(/\s/g, ' ')).toBe('1 200 Kč');
  });
  it('clamp01 drží hodnoty v intervalu 0..1', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.25)).toBe(0.25);
    expect(clamp01(2)).toBe(1);
    expect(Number.isNaN(clamp01(Number.NaN))).toBe(true);
  });
  it('lerp interpoluje i extrapoluje', () => {
    expect(lerp(2, 10, 0)).toBe(2);
    expect(lerp(2, 10, 0.25)).toBe(4);
    expect(lerp(2, 10, 1)).toBe(10);
    expect(lerp(2, 10, 1.5)).toBe(14);
  });
  it('smoothstep je 0/1 mimo rozsah a 0,5 uprostřed', () => {
    expect(smoothstep(2, 4, 1)).toBe(0);
    expect(smoothstep(2, 4, 2)).toBe(0);
    expect(smoothstep(2, 4, 3)).toBe(0.5);
    expect(smoothstep(2, 4, 4)).toBe(1);
    expect(smoothstep(2, 4, 5)).toBe(1);
  });
  it('distance2D měří vzdálenost v rovině x–z', () => {
    expect(distance2D({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(5);
    expect(distance2D({ x: 3, z: 4 }, { x: 0, z: 0 })).toBe(5);
    expect(distance2D({ x: 1, z: 2 }, { x: 1, z: 2 })).toBe(0);
  });
  it('wrap vrací kladný zbytek i pro záporné hodnoty', () => {
    expect(wrap(12, 5)).toBe(2);
    expect(wrap(-1, 5)).toBe(4);
    expect(wrap(-6, 5)).toBe(4);
    expect(wrap(1.25, 1)).toBeCloseTo(0.25, 12);
  });
});

describe('damp', () => {
  it('při nulovém čase nebo nulové rychlosti zůstává na počáteční hodnotě', () => {
    expect(damp(3, 10, 2, 0)).toBe(3);
    expect(damp(3, 10, 0, 5)).toBe(3);
    expect(damp(-4, 8, 1.5, 0)).toBe(-4);
  });

  it('za jeden poločas (lambda = ln 2, dt = 1) urazí přesně polovinu vzdálenosti oběma směry', () => {
    expect(damp(0, 10, Math.LN2, 1)).toBeCloseTo(5, 12);
    expect(damp(10, 0, Math.LN2, 1)).toBeCloseTo(5, 12);
    expect(damp(-10, 10, Math.LN2, 1)).toBeCloseTo(0, 12);
  });

  it('velký krok lambda krát dt doběhne prakticky na cíl', () => {
    expect(damp(0, 7, 100, 1)).toBeCloseTo(7, 12);
    expect(damp(7, -2, 50, 2)).toBeCloseTo(-2, 12);
  });

  it('opakované kroky monotonně konvergují k cíli a nikdy ho nepřestřelí', () => {
    let x = 0;
    for (let i = 0; i < 200; i++) {
      const next = damp(x, 10, 2, 0.1);
      expect(next).toBeGreaterThanOrEqual(x);
      expect(next).toBeLessThanOrEqual(10);
      x = next;
    }
    expect(x).toBeCloseTo(10, 6);
  });

  it('výsledek nezávisí na rozdělení stejného celkového času na kroky (do přesnosti zaokrouhlení)', () => {
    const once = damp(0, 10, 1.3, 1);
    const twice = damp(damp(0, 10, 1.3, 0.37), 10, 1.3, 0.63);
    expect(twice).toBeCloseTo(once, 12);
  });
});
