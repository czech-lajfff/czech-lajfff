import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { moonAt, moonLight, moonPosition } from '../../src/city/moon';
import { MOON_PEAK, moonDirect, sunLight } from '../../src/world/skyLight';

const DEG = 180 / Math.PI;
const utc = (s: string) => Date.parse(s + ':00Z');

// referenční hodnoty: U.S. Naval Observatory (aa.usno.navy.mil, API rstt/oneday a moon/phases), souřadnice Staroměstského nám., UTC
describe('Měsíc nad Prahou', () => {
  it('východy a západy sedí na ±0,4° výšky (horní okraj na obzoru s refrakcí = střed −0,83°)', () => {
    for (const t of ['2026-06-30T02:41', '2026-06-30T20:09', '2026-12-16T10:44', '2026-12-16T22:39', '2026-12-24T07:47', '2026-12-24T15:15', '2027-03-08T05:21', '2027-03-08T17:18']) {
      expect(Math.abs(moonAt(utc(t)).elevation * DEG + 0.83), t).toBeLessThan(0.4);
    }
  });
  it('při horní kulminaci je přesně na jihu', () => {
    for (const t of ['2026-06-30T23:56', '2026-12-16T16:35', '2027-03-08T11:12']) expect(Math.abs(moonAt(utc(t)).azimuth * DEG - 180), t).toBeLessThan(0.6);
  });
  it('fáze: nov, čtvrti a úplněk', () => {
    expect(moonAt(utc('2026-12-09T00:52')).lit).toBeLessThan(0.01);
    expect(moonAt(utc('2026-12-24T01:28')).lit).toBeGreaterThan(0.99);
    expect(moonAt(utc('2026-06-29T23:56')).lit).toBeGreaterThan(0.99);
    for (const t of ['2026-12-17T05:42', '2026-12-30T18:59', '2026-06-08T10:00', '2026-06-21T21:55']) expect(moonAt(utc(t)).lit, t).toBeCloseTo(0.5, 1);
    expect(moonAt(utc('2026-12-17T05:42')).waxing).toBe(true);
    expect(moonAt(utc('2026-12-30T18:59')).waxing).toBe(false);
  });
  it('místní čas počítá s letním časem', () => {
    expect(moonPosition(2026, 5, 30, 22.15).elevation).toBeCloseTo(moonAt(utc('2026-06-30T20:09')).elevation, 6);
    expect(moonPosition(2026, 11, 24, 16.25).elevation).toBeCloseTo(moonAt(utc('2026-12-24T15:15')).elevation, 6);
  });
  it('místní čas v den změny letního času i přes půlnoc a přelom roku sedí na UTC', () => {
    // 29. 3. 2026 12:00 SELČ = 10:00 UTC; 25. 10. 2026 12:00 SEČ = 11:00 UTC.
    expect(moonPosition(2026, 2, 29, 12).elevation).toBeCloseTo(moonAt(utc('2026-03-29T10:00')).elevation, 10);
    expect(moonPosition(2026, 9, 25, 12).elevation).toBeCloseTo(moonAt(utc('2026-10-25T11:00')).elevation, 10);
    // 31. 12. 2026 24:00 SEČ = 1. 1. 2027 00:00 SEČ = 31. 12. 2026 23:00 UTC.
    const end = moonPosition(2026, 11, 31, 24), next = moonPosition(2027, 0, 1, 0), utcEnd = moonAt(utc('2026-12-31T23:00'));
    for (const got of [end, next]) {
      expect(got.elevation).toBeCloseTo(utcEnd.elevation, 10);
      expect(got.azimuth).toBeCloseTo(utcEnd.azimuth, 10);
      expect(got.lit).toBeCloseTo(utcEnd.lit, 10);
    }
  });
});

describe('měsíční světlo', () => {
  const m = (elev: number, lit: number) => ({ elevation: elev / DEG, azimuth: 0, lit, waxing: true });
  it('úplněk vysoko 1, čtvrť asi šestina, pod obzorem a v novu 0', () => {
    expect(moonLight(m(50, 1))).toBe(1);
    expect(moonLight(m(50, 0.5))).toBeCloseTo(0.165, 2);
    expect(moonLight(m(-1, 1))).toBe(0);
    expect(moonLight(m(50, 0))).toBe(0);
    expect(moonLight(m(5, 1))).toBeLessThan(0.6);
  });
  it('nepotká se se Sluncem: směr světla se mění jen při nulové síle', () => {
    const c = new THREE.Color();
    for (let e = -20; e <= 20; e += 0.05) expect(Math.min(sunLight(e, c), moonDirect(e, 1, c))).toBe(0);
    expect(moonDirect(-12, 1, c)).toBeCloseTo(MOON_PEAK);
    expect(moonDirect(-12, 0.02, c)).toBe(0);
  });
});
