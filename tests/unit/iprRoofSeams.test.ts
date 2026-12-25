import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { IprFace, RoofPoint } from '../../src/data/ipr3d';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';

const face = (...points: IprFace['points']): IprFace => ({ kind: 1, points });
const house = (...ring: RoofPoint[]) => ({
  id: 1, h: 10, p: Float32Array.from(ring.flatMap(([x, , z]) => [x, z])),
});

const a: RoofPoint = [0, 8, 0], b: RoofPoint = [0, 8, 8], c: RoofPoint = [5, 12, 8];
const d: RoofPoint = [5, 12.04, 0], e: RoofPoint = [10, 8, 4], f: RoofPoint = [2, 8, 11];

// ABC a ACD projdou kontrolou podobnosti rovin v obou směrech. Prodloužení
// první roviny ale sníží D na hraně CD, prodloužení druhé sníží B na BC.
it.each([false, true])('zachová konce hran obou sousedních svahů (obráceně: %s)', reverse => {
  const faces = [face(a, b, c), face(a, c, d), face(c, d, e), face(b, f, c)];
  if (reverse) faces.reverse();
  const roof = fitIprRoof(house(a, b, f, c, e, d), faces, 0)!;
  expect(roof.eave).toBeCloseTo(reverse ? 7.96 : 8, 6);
  expect(roof.farRisers).toHaveLength(0);
  for (const surface of [roof.near, roof.far]) {
    expect(surface).toHaveLength(4);
    for (const tri of surface) expect(roofNormal(tri)[1]).toBeGreaterThan(0);
    for (const vertex of [b, d]) {
      const ends = surface.flat().filter(([x, , z]) => x === vertex[0] && z === vertex[2]);
      expect(ends).toHaveLength(2);
      for (const p of ends) expect(p[1]).toBeCloseTo(vertex[1], 6);
    }
    const ray = new Ray(new Vector3(4.9, 12.21, 2), new Vector3(1, -2, 0).normalize());
    const hits = surface.filter(([u, v, w]) => {
      const hit = ray.intersectTriangle(new Vector3(...u), new Vector3(...v), new Vector3(...w), true, new Vector3());
      return hit && hit.distanceTo(ray.origin) < .4;
    });
    expect(hits).toHaveLength(1);
  }
  expect(roof.farJoins).toEqual(roof.joins);
});

it('i v rozdělené skupině odstraní vnitřní vrchol skutečně rovinné části', () => {
  const p: RoofPoint = [1, 8.8, 4];
  const roof = fitIprRoof(house(a, b, c, d), [face(a, b, p), face(b, c, p), face(c, a, p), face(a, c, d)], 0)!;
  expect(roof.near).toHaveLength(4);
  expect(roof.far).toHaveLength(2);
  expect(roof.far.flat()).toContainEqual(d);
  expect(roof.far.flat()).not.toContainEqual(p);
});

it('zachová dvůr ve svahu i skutečný schod při okraji', () => {
  const rec = { ...house(a, b, [10, 8, 8], [10, 8, 0]), holes: [Float32Array.of(1, 2, 2, 2, 2, 3, 1, 3)] };
  const roof = fitIprRoof(rec, [face(a, b, c), face(a, c, d),
    face([5, 9, 0], [5, 9, 8], [10, 9, 8]), face([5, 9, 0], [10, 9, 8], [10, 9, 0])], 0)!;
  expect(roof.farRisers).toHaveLength(1);
  expect(roof.farRisers[0]).toMatchObject({ lowA: 9, lowB: 9, nx: 1 });
  expect(roof.farRisers).toEqual(roof.risers);
  for (const surface of [roof.near, roof.far]) {
    expect(surface.reduce((sum, t) => sum + roofNormal(t)[1] / 2, 0)).toBeCloseTo(79, 6);
    const ray = new Ray(new Vector3(1.5, 20, 2.5), new Vector3(0, -1, 0));
    for (const [u, v, w] of surface) {
      expect(ray.intersectTriangle(new Vector3(...u), new Vector3(...v), new Vector3(...w), false, new Vector3())).toBeNull();
    }
  }
});
