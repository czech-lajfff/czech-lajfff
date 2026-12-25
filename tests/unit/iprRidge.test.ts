import { divideRidge } from '../../src/world/iprRidge';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile, type RoofPoint } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitIprRoof, fitRidgeRoofs, roofNormal } from '../../src/world/iprRoof';
import { sampleHeight } from '../../src/world/heightfield';

const read = (file: string) => readFileSync('public/data/' + file);
const terrain = decodeTerrain(read('terrain.bin'));
const records = decodeTile(read('world/t_-2_-2.bin')).buildings;
const data = decodeIprTile(Uint8Array.from(read('ipr-3d/t_-2_-2.bin')).buffer, -2, -2);
const ids = [28701196, 28701197];
const pair = ids.map(id => records.find(r => r.id === id)!);
const input = new Map(ids.map((id, i) => [id, data.get(1037 + i)!]));
const base = ({ p }: typeof pair[number]) => Math.min(...Array.from({ length: p.length / 2 },
  (_, i) => sampleHeight(terrain, p[i * 2], p[i * 2 + 1])));
const key = (p: RoofPoint) => p.map(Math.fround).join();

it('čp. 228/229 mají společný hřeben, protilehlé intervaly a zachované stupně', () => {
  const roofs = fitRidgeRoofs(pair, input, base)!;
  expect(fitRidgeRoofs([...pair].reverse(), new Map([...input].reverse()), base)).toEqual(roofs);
  const [a, b] = ids.map(id => roofs.get(id)!);
  expect([a.internalEdge, b.internalEdge]).toEqual([10, 9]);
  expect([a.details.length, b.details.length]).toEqual([10, 29]);
  for (const roof of [a, b]) {
    expect(roof.seamWidth).toBeLessThan(0.51);
    expect(roof.far).toEqual(roof.near);
  }
  // Kontrola na skutečné mřížce GPU. I zaniklý mikrointerval musí
  // po sečtení obou polovin nechat přesně tentýž vnější obvod.
  const sides = new Set<string>();
  const xz = ([x, , z]: RoofPoint) => [Math.fround(x), Math.fround(z)].join();
  function add(p: RoofPoint, q: RoofPoint) {
    const u = xz(p), v = xz(q);
    expect(u).not.toBe(v);
    expect(sides.has(u + '/' + v)).toBe(false);
    if (!sides.delete(v + '/' + u)) sides.add(u + '/' + v);
  }
  for (const roof of [a, b]) {
    for (const t of roof.near) {
      expect(roofNormal(t.map(p => p.map(Math.fround)) as typeof t)[1]).toBeGreaterThan(0);
      t.forEach((p, i) => add(p, t[(i + 1) % 3]));
    }
    for (const edge of roof.joins) add(edge.a, edge.b);
  }
  expect(sides.size).toBe(0);
  const points = new Set(a.near.flat().map(key));
  const common = new Set(b.near.flat().map(key).filter(p => points.has(p)));
  const profile = (mesh: typeof a.near, reverse: boolean) => mesh.flatMap(t => t.flatMap((p, i) => {
    const u = key(p), v = key(t[(i + 1) % 3]);
    return common.has(u) && common.has(v) ? [reverse ? [v, u] : [u, v]] : [];
  })).sort();
  // Sedm úseků, na jednom uzlu dvě skutečné kóty stupně.
  expect(common.size).toBe(9);
  expect(profile(a.near, false)).toHaveLength(7);
  expect(profile(a.near, false)).toEqual(profile(b.far, true));
  expect(Math.max(...[...common].map(p => Number(p.split(',')[1])))).toBeCloseTo(60.35771, 4);
  const steps = a.risers.flatMap(s => [s.a[1] - s.lowA, s.b[1] - s.lowB]);
  for (const h of [.117, .158391]) expect(steps.some(y => Math.abs(h - y) < .001)).toBe(true);
});

it('samotný člen, záměna výšek nebo jiný obrys neaktivuje ani jednu stranu', () => {
  for (const [i, rec] of pair.entries()) {
    const faces = input.get(rec.id)!;
    expect(fitIprRoof(rec, faces, base(rec))).toBeNull();
    expect(fitRidgeRoofs(pair, new Map([[rec.id, faces]]), base)).toBeUndefined();
    expect(fitRidgeRoofs([rec], input, base)).toBeUndefined();
    expect(fitRidgeRoofs([...pair, rec], input, base)).toBeUndefined();
    const altered = structuredClone(input);
    altered.get(rec.id)![0].points[0][1] += .001;
    expect(fitRidgeRoofs(pair, altered, base)).toBeUndefined();
    const other = structuredClone(pair);
    other[i].p[2 * (i ? 9 : 10)] += .008;
    expect(fitRidgeRoofs(other, input, base)).toBeUndefined();
  }
});

it('dvě různé výšky nad vlastní hranicí nelze zaměnit za spojitý hřeben', () => {
  const block = (x: number): [number, number][] => [[x, 0], [x + 4, 0], [x + 4, 5], [x, 5], [x, 0]];
  const panels = (x: number, y: number): [RoofPoint, RoofPoint, RoofPoint][] => {
    const [a, b, c, d] = block(x).map(([u, v]): RoofPoint => [u === 4 ? u : u < 4 ? -.3 : 8.6, y, v ? 5.2 : -.4]);
    return [[a, b, c], [c, d, a]];
  };
  const rings = [block(0), block(4)];
  expect(divideRidge(rings, [...panels(0, 6), ...panels(4, 6)])).toHaveLength(2);
  expect(() => divideRidge(rings, [...panels(0, 6), ...panels(4, 7)])).toThrow(/Nesouhlas hran hřebene/);
  expect(() => divideRidge([block(0), block(4.008)], [...panels(0, 6), ...panels(4.008, 6)])).toThrow();
});
