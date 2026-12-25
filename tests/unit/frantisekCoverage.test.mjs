import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { coverage, digest, joinParts, sideProbe } from '../../tools/ipr-3d/frantisek-coverage.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const rect = (x, z, u, v) => [[x, z], [u, z], [u, v], [x, v]];
function patch(x, z, u, v, y = 5) {
  const [a, b, c, d] = rect(x, z, u, v).map(([s, t]) => [s, y, t]);
  return [[a, d, b], [c, b, d]];
}

describe('Plocha a řezy nezávislé na sjednocení polygonů', () => {
  const rings = [rect(0, 0, 4, 4)];

  it('nevyruší stejně velkou mezeru a překryv, ani třetí vrstvu', () => {
    const plates = [...patch(0, 0, 2, 4), ...patch(1, 0, 3, 4)];
    const c = coverage(rings, plates, 1.5, 2);
    expect(c).toMatchObject({ area: 16, projectedSum: 16, covered: 12, missing: 4, multiple: 4, excess: 4 });
    expect(c.x.minus.multiple).toBe(4);
    expect(c.z.plus).toMatchObject({ multiple: 1, missing: 1, covered: 3 });
    const triple = coverage(rings, [...plates, ...patch(1, 0, 2, 4)]);
    expect(triple.multiple).toBe(4);
    expect(triple.excess).toBe(8);
    expect(triple.hist.inside[3]).toBe(4);
  });

  it('dělí pás i v průsečíku uvnitř obou hran', () => {
    // z < x a z < 4 − x; průnik má vrchol (2,2), který není ve vstupu.
    const a = [[0, 0, 0], [4, 1, 0], [4, 2, 4]], b = [[0, 0, 0], [4, 1, 0], [0, 2, 4]];
    for (const surface of [[a, b], [b, a]]) {
      expect(coverage(rings, surface)).toMatchObject({ area: 16, covered: 12, missing: 4, multiple: 4 });
    }
  });

  it('rozliší dvůr, ostrov s vlastním otvorem a vnější přesah bez ohledu na orientaci', () => {
    const nested = [rect(0, 0, 10, 10), rect(1, 1, 9, 9), rect(2, 2, 8, 8).reverse(), rect(3, 3, 7, 7)];
    const c = coverage(nested, patch(-1, -1, 11, 11), 5, 5);
    expect(c).toMatchObject({ area: 56, covered: 56, missing: 0, inHoles: 44, beyond: 44 });
    expect(c.x.plus).toMatchObject({ covered: 4, inHoles: 6, beyond: 2 });
    expect(c.z.minus).toEqual(c.x.plus);
    expect(coverage(nested, [])).toMatchObject({ covered: 0, missing: 56 });
  });

  it('měří obě strany přesně na hraně bez dvojího započítání a bez zprůměrování kót', () => {
    const west = patch(0, 0, 2, 4);
    const half = coverage(rings, west, 2, 2);
    expect(half.x.minus.covered).toBe(4);
    expect(half.x.plus.missing).toBe(4);
    const east = patch(2, 0, 4, 4).map(t => t.map(([x, , z]) => [x, 3 + z, z]));
    const all = coverage(rings, [...west, ...east], 2, 2);
    expect(all).toMatchObject({ covered: 16, multiple: 0, missing: 0 });
    expect(all.x.intervals.map(i => i.delta)).toEqual([[2, -2]]);
    expect(all.z.intervals.every(i => i.delta.every(d => d === 0))).toBe(true);
    const double = coverage(rings, [...west, ...east, ...east], 2, 2);
    expect(double.x.plus.multiple).toBe(4);
    expect(double.x.intervals[0].delta).toBeNull();
    expect(double.x.intervals[0].sides[1].start).toEqual([3, 3]);
  });

  it('nezahodí úzký klín ani mimo počátek', () => {
    const tiny = [[[-8, 2, -501], [-7, 2, -501], [-8, 3, -500.999999]]];
    const c = coverage([rect(-9, -502, -6, -499)], tiny);
    expect(c.covered).toBeCloseTo(5e-7, 12);
    expect(c.missing).toBeCloseTo(9 - 5e-7, 12);
  });

  it('odmítne vadný obrys, nečíselný vrchol a nulový průmět', () => {
    expect(() => coverage([[[0, 0], [2, 2], [0, 2], [2, 0]]], [])).toThrow();
    expect(() => coverage([...rings, rect(5, 5, 6, 6)], [])).toThrow();
    expect(() => coverage(rings, patch(0, 0, 1, 1, NaN))).toThrow();
    expect(() => coverage(rings, patch(0, 0, 1, 0))).toThrow();
  });
});

describe('Lokální sonda za svislým lícem', () => {
  const probe = (plates, sign) => sideProbe(new Vector3(0, 4, 0), new Vector3(1, 0, 0),
    plates.map(t => t.map(p => new Vector3(...p))), sign);
  const narrow = patch(-0.001, -1, 0, 1);

  it('nepřeskočí milimetrovou desku; před lícem je volno', () => {
    const back = probe(narrow, -1);
    expect(back.fixed.high).toBe(false);
    expect(back.step).toBeCloseTo(0.000125, 10);
    expect(back.consistent).toBe(true);
    expect(probe(narrow, 1).consistent).toBe(true);
  });

  it('nepotvrdí chybějící rub, krytinu před lícem ani dvě vrstvy', () => {
    expect(probe([], -1).consistent).toBe(false);
    expect(probe(patch(0, -1, 1, 1), 1).consistent).toBe(false);
    expect(probe([...narrow, ...narrow], -1).consistent).toBe(false);
  });
});

describe('Úplná čtveřice IPR3 pro jedinou doloženou vazbu', () => {
  const binding = { source: digest('list'), footprint: digest('jih'), id: 6837895, iprId: 71290 };
  const make = kind => encodeTiles([{ slot: 30, faces: patch(-2, -502, 2, -498).map(points => ({ kind, points })) }])
    .map(p => ({ ...p, binding }));
  const parts = make(1);
  const expected = list => ({ ...binding, slot: 30, hashes: Object.fromEntries(list.map(p => [p.file, digest(p.bytes)])) });
  const manifest = expected(parts);

  it('všech 24 pořadí dává tutéž síť', () => {
    const faces = joinParts(parts, manifest);
    expect(coverage([rect(-2, -502, 2, -498)], faces.map(f => f.points)))
      .toMatchObject({ area: 16, covered: 16, missing: 0, multiple: 0 });
    let count = 0;
    for (const a of parts) for (const b of parts) for (const c of parts) for (const d of parts) {
      const order = [a, b, c, d];
      if (new Set(order).size !== 4) continue;
      expect(joinParts(order, manifest)).toEqual(faces);
      count++;
    }
    expect(count).toBe(24);
  });

  it('nikdy nevrátí neúplnou, opakovanou, porušenou či cizí část', () => {
    const [part, ...rest] = parts;
    expect(() => joinParts(rest, manifest)).toThrow();
    expect(() => joinParts([...parts, part], manifest)).toThrow();
    expect(() => joinParts([...rest, rest[0]], manifest)).toThrow();
    for (const change of [{ source: digest('jiný list') }, { footprint: digest('sever') }, { iprId: 70545 }, { id: 1 }]) {
      expect(() => joinParts([{ ...part, binding: { ...binding, ...change } }, ...rest], manifest)).toThrow();
    }
    const bytes = Buffer.from(part.bytes);
    bytes[20] ^= 1;
    expect(() => joinParts([{ ...part, bytes }, ...rest], manifest)).toThrow(/otisk/);
  });

  it('i se shodným otiskem kontroluje hlavičku, úplnost, slot a druh plochy', () => {
    const [a, b, ...rest] = parts;
    for (const bad of [make(2), make(3), [{ ...a, bytes: b.bytes }, b, ...rest],
      [{ ...a, bytes: a.bytes.subarray(0, -1) }, b, ...rest]]) {
      expect(() => joinParts(bad, expected(bad))).toThrow();
    }
    expect(() => joinParts(parts, { ...manifest, slot: 31 })).toThrow();
  });
});
