import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { ringArea } from '../../src/core/util';
import type { IprFace } from '../../src/data/ipr3d';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';

const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });

// Stupeň na x=5 končí v B na z=4. Vlevo od B je okap jen o pár mm
// dál než deska. Bok vedený podél ní by měl vyšší stranu mimo dům.
function sample(z: number, corner = false) {
  const rec = { id: 1, h: 10, p: Float32Array.of(0, 0, 10, 0, 10, z, ...(corner ? [5, 5, 4.875, 4.015625] : []), 0, 4) };
  const iprRoof = fitIprRoof(rec, [
    face([0, 9, 4], [5, 9, 4], [0, 9, 0]), face([0, 9, 0], [5, 9, 4], [5, 9, 0]),
    face([5, 12, 0], [5, 12, 4], [10, 12, 0]), face([10, 12, 0], [5, 12, 4], [10, 12, z]),
  ], 0)!;
  return { rec, base: 0, top: 10, iprRoof };
}

it.each([false, true])('uzavře klín od konce stupně až k okapu (roh: %s)', corner => {
  const info = sample(corner ? 5 : 4.03125, corner);
  const { rec, iprRoof: roof } = info;
  for (const [mesh, steps, joins, g] of [
    [roof.near, roof.risers, roof.joins, buildTileGeometry([info], () => false)!],
    [roof.far, roof.farRisers, roof.farJoins, buildLodGeometry([{ b: rec, base: 0, tx: 0, tz: 0 }],
      undefined, true, new Map([[rec.id, info]]))!],
  ] as const) {
    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({ a: [5, 12, 0], b: [5, 12, 4], lowA: 9, lowB: 9, nx: -1 });
    const { a, b, lowA, lowB, nx, nz } = steps[1];
    expect(b).toEqual([5, 12, 4]);
    expect(lowB).toBe(9);
    expect(lowA).toBe(a[1]);
    if (corner) expect(a).toEqual([4.875, 9, 4.015625]);
    else {
      expect(a[0]).toBeCloseTo(5, 3);
      expect(a[1]).toBeCloseTo(9 + 3 * a[0] / 10, 10);
      expect(a[2]).toBeCloseTo(4 + .03125 * a[0] / 10, 10);
    }
    expect(joins.flatMap(j => [j.a, j.b]).filter(p => p.every((v, i) => v === a[i]))).toHaveLength(2);
    expect(mesh.reduce((area, t) => area + roofNormal(t)[1] / 2, 0)).toBeCloseTo(Math.abs(ringArea(rec.p)), 8);

    // Líc i rub skutečných indexů, nikoli jen deklarovaná normála.
    const n = new Vector3(nx, 0, nz);
    const top = (sign: number) => {
      const d = Math.min(.015, Math.hypot(a[0] - b[0], a[2] - b[2]) / 5);
      const origin = new Vector3(...a).lerp(new Vector3(...b), .5).setY(20).addScaledVector(n, sign * d);
      const ray = new Ray(origin, new Vector3(0, -1, 0));
      return Math.max(...mesh.map(([p, q, r]) => ray.intersectTriangle(
        new Vector3(...p), new Vector3(...q), new Vector3(...r), true, new Vector3())?.y ?? -Infinity));
    };
    expect(Number.isFinite(top(1))).toBe(true);
    expect(top(-1)).toBeGreaterThan(top(1));
    const vertex = (i: number) => new Vector3().fromArray(g.position, g.index[i] * 3);
    for (const t of [.25, .75]) {
      const p = new Vector3(...a).lerp(new Vector3(5, (b[1] + lowB) / 2, 4), t);
      const hits = (sign: number) => {
        const ray = new Ray(p.clone().addScaledVector(n, sign * .001), n.clone().multiplyScalar(-sign));
        let count = 0;
        for (let i = 0; i < g.index.length; i += 3) {
          const hit = ray.intersectTriangle(vertex(i), vertex(i + 1), vertex(i + 2), true, new Vector3());
          if (hit && hit.distanceTo(p) < .001) count++;
        }
        return count;
      };
      expect([hits(1), hits(-1)]).toEqual([1, 0]);
    }
  }
});

it('nemění platný bok širší výplně', () => {
  const { iprRoof } = sample(4.125);
  for (const steps of [iprRoof.risers, iprRoof.farRisers]) {
    expect(steps[1]).toMatchObject({ a: [0, 9, 4], b: [5, 12, 4], lowA: 9, lowB: 9, nz: -1 });
  }
});
