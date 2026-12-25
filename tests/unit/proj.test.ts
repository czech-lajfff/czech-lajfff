import { describe, it, expect } from 'vitest';
import { toLocal, toLatLon, ORIGIN } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import * as toolsProj from '../../tools/lib/proj.mjs';

describe('projekce WGS84 → lokální metry', () => {
  it('počátek je na Staroměstském náměstí', () => {
    const [x, z] = toLocal(ORIGIN.lat, ORIGIN.lon);
    expect(Math.abs(x)).toBeLessThan(1e-6);
    expect(Math.abs(z)).toBeLessThan(1e-6);
  });
  it('sever je −z, východ +x', () => {
    const [, zn] = toLocal(ORIGIN.lat + 0.01, ORIGIN.lon);
    const [xe] = toLocal(ORIGIN.lat, ORIGIN.lon + 0.01);
    expect(zn).toBeLessThan(0);
    expect(xe).toBeGreaterThan(0);
  });
  it('vzdálenosti odpovídají realitě (Staroměstské nám. → Petřínská rozhledna ≈ 1,87 km)', () => {
    const [x, z] = toLocal(50.08351, 14.39509);
    expect(Math.hypot(x, z)).toBeGreaterThan(1800);
    expect(Math.hypot(x, z)).toBeLessThan(1950);
  });
  it('inverzní projekce', () => {
    const [lat, lon] = toLatLon(...toLocal(50.0644, 14.418));
    expect(lat).toBeCloseTo(50.0644, 6);
    expect(lon).toBeCloseTo(14.418, 6);
  });
  it('runtime a pipeline používají stejnou projekci', () => {
    for (const [lat, lon] of [[50.09, 14.40], [50.06, 14.45]]) {
      const a = toLocal(lat, lon), b = toolsProj.toLocal(lat, lon);
      expect(a[0]).toBeCloseTo(b[0], 9);
      expect(a[1]).toBeCloseTo(b[1], 9);
    }
  });
});
