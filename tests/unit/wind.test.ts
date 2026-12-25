import { describe, expect, it } from 'vitest';
import { boatBob, boatDrift, planeDrift, turbulence, whitecaps, windAt } from '../../src/city/wind';

describe('vítr', () => {
  const series = (mean: number, gust: number) => Array.from({ length: 6000 }, (_, i) => windAt(i * 0.1, mean, gust));
  it('kolísá kolem průměru a v nárazech se blíží k hodnotě z dat, nikdy ji výrazně nepřekročí', () => {
    const v = series(7, 15), avg = v.reduce((a, b) => a + b, 0) / v.length;
    expect(Math.abs(avg - 7)).toBeLessThan(1.5);
    expect(Math.max(...v)).toBeGreaterThan(11);
    expect(Math.max(...v)).toBeLessThan(16);
    expect(Math.min(...v)).toBeGreaterThan(4);
  });
  it('mění se plynule', () => {
    const v = series(10, 22);
    for (let i = 1; i < v.length; i++) expect(Math.abs(v[i] - v[i - 1])).toBeLessThan(1.5);
  });
  it('bezvětří i nárazy menší než průměr nevadí', () => {
    expect(windAt(3, 0, 0)).toBe(0);
    expect(windAt(3, 5, 2)).toBeGreaterThan(0);
  });
  it('nulový vítr je po celou dobu nulový a nic neunáší', () => {
    for (let t = -30; t <= 300; t += 0.37) {
      expect(windAt(t, 0, 0)).toBeCloseTo(0, 12);
      expect(planeDrift(0, 500)).toBeCloseTo(0, 12);
      expect(boatDrift(0)).toBeCloseTo(0, 12);
      expect(turbulence(t, 0, 500)).toBeCloseTo(0, 12);
      expect(whitecaps(0)).toBeCloseTo(0, 12);
    }
  });
  it('slabý vítr s letadlem ani lodí nehne, silný jen mírně a u země vůbec', () => {
    expect(planeDrift(2, 200)).toBe(0);
    expect(boatDrift(2)).toBe(0);
    expect(planeDrift(15, 0)).toBe(0);
    expect(planeDrift(15, 200)).toBeLessThanOrEqual(6);
    expect(boatDrift(15)).toBeLessThan(0.7);
    for (let t = 0; t < 100; t += 0.1) expect(Math.abs(turbulence(t, 20, 300))).toBeLessThan(0.2);
  });
  it('vlny a čepičky rostou s větrem', () => {
    expect(boatBob(12)).toBeGreaterThan(boatBob(2));
    expect(whitecaps(5)).toBe(0);
    expect(whitecaps(17)).toBe(1);
  });
});
