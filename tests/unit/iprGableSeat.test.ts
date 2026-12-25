import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { IprFace } from '../../src/data/ipr3d';
import { fitIprRoof, GABLE_SNAP, type IprRoof } from '../../src/world/iprRoof';

// D193: díl IPR budovy OSM 30093849 (dlaždice 1/0) po převodu do formátu dávky. Vyšší deska 27,4 m
// sahá k severní fasádě, bok výplně u ní vedl do 0,1 m od stěny a jeho vyšší strana neměla plochu.
const rec = {
  id: 1, h: 20.7, t: 'yes',
  p: Float32Array.of(878.3, 205.7, 873.5, 200.5, 861.3, 209.4, 862.5, 211.4, 864.1, 211.2, 866.4, 213.8),
};
const base = 11.185000324249257;
const upper = 27.4, lower = 15.4;
const faces: IprFace[] = ([
  [upper, [[861.3, 209.4], [860.8, 209.7], [860.8, 209.5]]],
  [upper, [[861.4, 209.1], [861.5, 209.7], [861.3, 209.4]]],
  [upper, [[861.3, 209.4], [860.8, 209.5], [861.4, 209.1]]],
  [upper, [[864.1, 211.2], [864, 211.2], [864.6, 210.9]]],
  [upper, [[864.6, 210.9], [866.3, 213.6], [864.1, 211.2]]],
  [upper, [[862.5, 211.4], [861.5, 209.7], [861.4, 209.1]]],
  [upper, [[861.4, 209.1], [862.7, 211.4], [862.5, 211.4]]],
  [lower, [[864, 211.2], [862.7, 211.4], [861.4, 209.1]]],
  [lower, [[861.4, 209.1], [864.6, 210.9], [864, 211.2]]],
  [lower, [[873.5, 200.2], [878.1, 205.4], [869.9, 202.9]]],
  [lower, [[866.4, 213.7], [866.3, 213.6], [864.6, 210.9]]],
  [lower, [[864.6, 210.9], [878.1, 205.4], [866.4, 213.7]]],
  [lower, [[862.2, 208.5], [864.6, 210.9], [861.4, 209.1]]],
  [lower, [[869.9, 202.9], [878.1, 205.4], [862.2, 208.5]]],
  [lower, [[878.1, 205.4], [864.6, 210.9], [862.2, 208.5]]],
] as const).map(([y, points]) => ({ kind: 1, points: points.map(([x, z]) => [x, y, z]) as IprFace['points'] }));

// Stejná sonda jako checkRisers v ipr-gables: za lícem stupně musí být vyšší plocha, před ním nižší.
function brokenSteps(roof: IprRoof) {
  const height = (mesh: IprRoof['near'], x: number, z: number) => {
    const ray = new Ray(new Vector3(x, 1000, z), new Vector3(0, -1, 0));
    let y = -Infinity;
    for (const [a, b, c] of mesh) {
      const hit = ray.intersectTriangle(new Vector3(...a), new Vector3(...b), new Vector3(...c), true, new Vector3());
      if (hit) y = Math.max(y, hit.y);
    }
    return y;
  };
  return ([[roof.near, roof.risers], [roof.far, roof.farRisers]] as const).flatMap(([mesh, steps]) => steps.filter(({ a, b, nx, nz }) => {
    const x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2, d = Math.min(.015, Math.hypot(b[0] - a[0], b[2] - a[2]) / 5);
    const low = height(mesh, x + nx * d, z + nz * d);
    return !(Number.isFinite(low) && height(mesh, x - nx * d, z - nz * d) > low);
  }));
}

const plan = (mesh: IprRoof['near']) => mesh.reduce((s, [a, b, c]) =>
  s + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);
const footprint = (() => {
  let twice = 0;
  for (let i = 0; i < rec.p.length; i += 2) {
    const j = (i + 2) % rec.p.length;
    twice += rec.p[i] * rec.p[j + 1] - rec.p[j] * rec.p[i + 1];
  }
  return Math.abs(twice) / 2;
})();

describe('Štít IPR u stěny OSM (D193)', () => {
  it('mez dosazení je krok mřížky IPR', () => expect(GABLE_SNAP).toBe(0.1));

  it('stupně celé střechy po dosazení štítu míří k nižší ploše v obou LOD', () => {
    const roof = fitIprRoof(rec, faces, base)!;
    expect(roof).not.toBeNull();
    expect(brokenSteps(roof)).toEqual([]);
    // Vyšší deska zůstala, jen bez úzkého zbytku u stěny. Střecha kryje celý obrys.
    for (const mesh of [roof.near, roof.far]) {
      expect(Math.max(...mesh.flat().map(p => p[1]))).toBeCloseTo(upper, 6);
      expect(Math.min(...mesh.flat().map(p => p[1]))).toBeCloseTo(lower, 6);
      expect(plan(mesh)).toBeCloseTo(footprint, 3);
    }
    expect(roof.risers.length).toBeGreaterThan(0);
  });

  it('bez vadného stupně zůstává střecha beze změny', () => {
    // Stejná budova bez vyšší desky: stupně nevznikají, výsledek je přímý převod.
    const flat = faces.filter(f => f.points[0][1] === lower);
    const roof = fitIprRoof(rec, flat, base)!;
    expect(roof).not.toBeNull();
    expect(roof.risers).toEqual([]);
    expect(brokenSteps(roof)).toEqual([]);
  });
});
