import { describe, expect, it } from 'vitest';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { coverage } from '../../tools/ipr-3d/roof-overlap.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { breakdown, offset, probe, splitStep } from '../../tools/ipr-3d/zlata-krytina.mjs';

describe('Rozklad průmětu krytiny', () => {
  const t = [[0, 4, 0], [2, 4, 0], [0, 4, 2]];
  const u = [[0, 5, 0], [2, 5, 0], [0, 5, 2]];
  const v = [[2, 5, 2], [2, 5, 0], [0, 5, 2]];
  it('neodečítá mezeru, nevynechá opačný směr ani jinou výšku', () => {
    expect(breakdown([t, v]).pairs).toEqual([]);
    expect(breakdown([t, u], coverage([t, v]).shape)).toMatchObject({
      gap: 2, outside: 0, overlap: 2, pairs: [{ i: 0, j: 1, area: 2 }],
    });
  });
  it('trojí krytí nelze sečíst po dvojicích', () => {
    expect(() => breakdown([t, u, t])).toThrow(/násobnost/);
    expect(() => breakdown([[t[0], t[1], t[1]]])).toThrow(/Neúplná/);
  });
});

describe('Dělení horní desky podle dolní hrany doložené stěnou', () => {
  const a = [1, 6, 2.01], b = [5, 6, 2.11], c = [3, 6, 4];
  const q = [3, 5.4, 2.0605], start = [1, 5.4, 2.01];
  const high = [a, b, c], low = [[5, 5.4, 1], q, start];
  const wall = [a, b, [5, 4, 2.11], q, start];
  function packed(tris) {
    const [file] = encodeTiles([{ slot: 1, faces: tris.map(points => ({ kind: 1, points })) }]);
    return decodeIprTile(Uint8Array.from(file.bytes).buffer, 0, 0).get(1).map(f => f.points);
  }
  it('sjednotí x/z před kodekem, ale nezarovná výšky a nezamlčí změnu obálky', () => {
    const original = structuredClone([high, low, wall]);
    const split = splitStep(high, low, wall);
    expect([high, low, wall]).toEqual(original);
    expect(splitStep([c, a, b], low, wall)).toEqual(split);
    expect(split[0][1]).toEqual([q[0], 6, q[2]]);
    expect(Math.abs(offset(a, b, q).distance)).toBeLessThan(.001);
    const before = packed([high, low]), after = packed([...split, low]);
    expect(breakdown(before).overlap).toBeGreaterThan(.01);
    expect(after[0][1][1] - after[2][1][1]).toBeCloseTo(.6, 8);
    const result = breakdown(after, coverage(before).shape);
    expect(result.overlap).toBeLessThan(1e-8);
    expect(result.gap).toBeGreaterThan(.01);
  });
  it('odmítne nedoloženou hranu, obrácený líc, chybějící stupeň i vzdálený uzel', () => {
    expect(splitStep(high, low, wall.slice(1))).toBeNull();
    expect(splitStep(high, [...low].reverse(), wall)).toBeNull();
    const moved = [q[0], q[1], q[2] + .001];
    expect(splitStep(high, [low[0], moved, start], [a, b, moved, start])).toBeNull();
    const flat = low.map(([x, , z]) => [x, 6, z]);
    expect(splitStep(high, flat, [a, b, flat[1], flat[2]])).toBeNull();
  });
});

it('příčný řez rozliší volný stupeň, zásah líce a stěnu mimo dosah 2 mm', () => {
  const cut = {
    from: { xz: [0, 0], y: [4, 4.6], open: .6 },
    to: { xz: [2, 0], y: [4, 4], open: 0 },
  };
  const wall = z => [[0, 4, z], [2, 4, z], [0, 4.6, z]];
  expect(probe(cut, [wall(-.003)]).hits).toEqual([]);
  expect(probe(cut, [wall(.003), wall(0)])).toMatchObject({
    x: 1, z: 0, height: .6, hits: [{ index: 1, vertical: true }],
  });
});
