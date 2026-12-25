import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { fitIprRoof } from '../../src/world/iprRoof';
import { asPolygon, triangulateFace } from '../../tools/ipr-3d/geometry.mjs';
import { ownedFragment, ownedRoofs, triangulateRoof } from '../../tools/ipr-3d/owned-roof.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const rec = { id: 8, h: 12, p: Float32Array.of(1, 1, 7, 1, 7, 7, 1, 7) };
const face = (...points) => ({ kind: 1, points });
const a = [1, 8.04, -1], b = [1, 8.04, 8], c = [8, 10, 8], d = [8, 10, -1];
const detail = { kind: 2, points: [[2, 10, 2], [2, 11, 2], [3, 10, 2]] };
const object = { id: 2, slot: 1, faces: [face(a, b, c), face(a, c, d), detail], invalid: [] };
const select = (o = object, r = rec, fit = fitIprRoof) => ownedFragment(o, [0, 0], r, 0, fit);

describe('Vlastnictví již oříznutého fragmentu IPR3', () => {
  it('ponechá přesné bajty místního dílu, dvůr, detaily i oba profily fasád', () => {
    const r = { ...rec, holes: [Float32Array.of(4, 4, 4, 6, 6, 6, 6, 4)] };
    const [north, south] = encodeTiles([object]);
    const original = structuredClone(object);
    const result = select(object, r);
    expect(object).toEqual(original);
    expect(encodeTiles([result])).toEqual([south]);
    const decode = f => decodeIprTile(Uint8Array.from(f.bytes).buffer, f.tx, f.tz).get(1);
    const roof = fitIprRoof(r, decode(south), 0);
    expect(roof).toEqual(fitIprRoof(r, [...decode(north), ...decode(south)], 0));
    expect(roof.details).toEqual([detail.points]);
    for (const joins of [roof.joins, roof.farJoins]) expect(joins.length).toBeGreaterThanOrEqual(8);
  });

  it.each(['near', 'far', 'eave', 'joins', 'farJoins', 'risers', 'farRisers', 'seamWidth', 'details'])(
    'odmítne i jedinou odchylku v %s v každé fázi zvlášť', key => {
      for (const packed of [false, true]) {
        const altered = (r, faces, base) => {
          const roof = fitIprRoof(r, faces, base);
          const full = faces.some(f => f.points.some(p => p[2] < 0));
          const rounded = !faces.some(f => f.points.some(p => p[1] === 8.04));
          if (full && packed === rounded) roof[key] = Array.isArray(roof[key]) ? [...roof[key], {}] : roof[key] + 1e-12;
          return roof;
        };
        expect(() => select(object, rec, altered)).toThrow();
      }
    });

  it('nepřijme ani dotyk obrysu s hranicí, přesah díry nebo neosaditelný díl', () => {
    for (const z of [0, -.01]) expect(() => select(object, { ...rec, p: [1, z, 7, 1, 7, 7] })).toThrow(/Obrys/);
    expect(() => select(object, { ...rec, holes: [[2, -1, 3, 2, 2, 3]] })).toThrow(/Obrys/);
    expect(() => select(object, { ...rec, minH: 1 })).toThrow(/osadit/);
  });

  it('neodstraní volnou desku ani část detailu a nepřijme dvojí pokrytí', () => {
    const extra = f => select({ ...object, faces: [...object.faces, f] });
    expect(() => extra(face(a, d, [1, 10, -3]))).toThrow(/Volný/);
    expect(() => extra({ kind: 2, points: [a, b, c] })).toThrow(/detail/);
    expect(() => extra(face([2, 10, 2], [3, 10, 6], [6, 10, 2]))).toThrow(/Překryv/);
  });

  it('nepřijme druhou vazbu OSM nebo IPR', async () => {
    const pair = { id: rec.id, slot: object.slot, iprId: object.id };
    for (const other of [{ ...pair, slot: 2, id: 3 }, { ...pair, slot: 2, iprId: 3 }]) {
      const batch = { tile: [0, 0], selection: [pair, other] };
      await expect(ownedRoofs([object], batch, {})).rejects.toThrow(/vazba/);
    }
  });

  it('odmítne samostatný řez mimo obrys i trojúhelník zhroucený kvantováním', () => {
    const extra = f => select({ ...object, faces: [...object.faces, f] });
    expect(() => extra(face([20, 8, 1], [20, 8, -1], [21, 8, 1]))).toThrow(/nesouvisí/);
    expect(() => extra(face([20, 8, 1], [20, 8, 1.01], [21, 8, 1]))).toThrow(/kvantování/);
  });

  it('neodřízne pokračování schválené pro IPRB, vyžaduje správného vlastníka, slot a zdroj', async () => {
    const objects = [object], batch = { tile: [0, 0], selection: [] };
    const proof = { owner: 't_0_0.bin', slot: object.slot, ipr: object.id };
    expect(await ownedRoofs(objects, batch, { borderProofs: [proof] })).toBe(objects);
    for (const change of [{ owner: 't_0_1.bin' }, { slot: object.slot + 1 }, { ipr: object.id + 1 }]) {
      await expect(ownedRoofs(objects, batch, { borderProofs: [{ ...proof, ...change }] })).rejects.toThrow(/vazba/);
    }
  });

  it('propustí běžný výběr beze změny', async () => {
    const objects = [{ ...object, faces: [face(b, c, [5, 11, 2])] }];
    expect(await ownedRoofs(objects, { tile: [0, 0] })).toBe(objects);
  });
});

it('přepojí pouze vnitřní úhlopříčku převrácenou na mřížce, ne obvod PolygonZ', () => {
  const ring = [[4, 10, 5], [3.91, 9.6, 3.3], [3.84, 9.3, 1.8], [6.3, 12.7, 1.6]];
  const rounded = p => p.map(v => Math.round(v * 10) / 10);
  const original = triangulateFace([ring]);
  expect(coverage(original.map(t => t.map(rounded))).overlap).toBeGreaterThan(.009);
  const next = triangulateRoof([ring], [0, 0, 500, 500]);
  expect(new Set(next.flat())).toEqual(new Set(ring));
  for (const project of [p => p, rounded]) {
    const shape = asPolygon(ring.map(project).map(([x, , z]) => [x, z]));
    const { gap, outside, overlap } = coverage(next.map(t => t.map(project)), shape);
    expect(gap + outside + overlap).toBeLessThan(1e-8);
  }
  expect(triangulateRoof([ring], [0, 2, 500, 502])).toEqual(original);
});
