import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { cross, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import polygon from 'polygon-clipping';

const read = f => Uint8Array.from(readFileSync('public/data/' + f + '/t_0_0.bin')).buffer;
const rec = decodeTile(read('world')).buildings.find(b => b.id === 585128463);
const roofs = decodeIprTile(read('ipr-3d'), 0, 0);
const src = roofs.get(2534);
const fp = Array.from({ length: rec.p.length / 2 }, (_, i) => [rec.p[i * 2], rec.p[i * 2 + 1]]);
const cast = (triangles, dir) => {
  const ray = new Ray(new Vector3(48.53399587, dir > 0 ? 0 : 50, 266.49580519), new Vector3(0, dir, 0));
  return triangles.flatMap(t => {
    const [a, b, c] = t.map(p => new Vector3(...p));
    const hit = ray.intersectTriangle(a, b, c, true, new Vector3());
    return hit ? [hit.y] : [];
  }).sort((a, b) => a - b);
};

it('zachová obě krytiny i opačně orientovaný rub 67200 v obou LOD', () => {
  const roof = fitIprRoof(rec, src, 8.818);
  expect(roof.details).toHaveLength(28);
  expect(roof.seamWidth).toBe(0);
  for (const mesh of [roof.near, roof.far]) {
    expect(mesh).toHaveLength(72);
    const gpu = mesh.map(t => t.map(p => p.map(Math.fround)));
    const shape = polygon.union(...gpu.filter(t => cross(t)[1] > 0).map(t => [t.map(([x, , z]) => [x, z])]));
    const perimeter = fp.reduce((s, [x, z], i) => {
      const [u, v] = fp[(i + 1) % fp.length];
      return s + Math.hypot(u - x, v - z);
    }, 0);
    expect(multiArea(polygon.xor([fp], shape))).toBeLessThan(perimeter * Math.hypot(2 ** -18, 2 ** -16));
    const above = cast(gpu, -1), below = cast(gpu, 1);
    expect(above).toHaveLength(2);
    expect(below).toHaveLength(1);
    expect(above[0]).toBeCloseTo(33.781, 3);
    expect(below[0]).toBeCloseTo(34.636, 3);
    expect(above[1]).toBeCloseTo(35.920, 3);
    const edges = new Map();
    for (const [j, t] of gpu.entries()) {
      expect(cross(t).reduce((s, x, i) => s + x * cross(mesh[j])[i], 0)).toBeGreaterThan(0);
      t.forEach((a, i) => {
        const b = t[(i + 1) % t.length];
        if (!edges.delete(b + '/' + a)) {
          expect(edges.has(a + '/' + b)).toBe(false);
          edges.set(a + '/' + b, [a, b]);
        }
      });
    }
    expect(edges.size).toBe(34);
    for (const { a, b } of roof.joins) expect(edges.delete(b.map(Math.fround) + '/' + a.map(Math.fround))).toBe(true);
    for (const [[x, , z], [u, , v]] of edges.values()) expect([x, z]).toEqual([u, v]);
  }
});

it('nepoužije neúplný, obrácený ani cizí plášť, změněnou kotvu či vysokou patu', () => {
  const wrong = structuredClone(src);
  wrong[39].points.reverse();
  for (const faces of [wrong, roofs.get(2454), src.filter((_, i) => i !== 39), [...src, src[39]], src.slice().reverse()]) {
    expect(fitIprRoof(rec, faces, 8.818)).toBeNull();
  }
  const changed = structuredClone(rec);
  changed.p[0] += .1;
  expect(fitIprRoof(changed, src, 8.818)).toBeNull();
  expect(fitIprRoof(rec, src, 32)).toBeNull();
});
