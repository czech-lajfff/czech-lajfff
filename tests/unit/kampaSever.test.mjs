import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { borders, inside, local, observations, route, select } from '../../tools/ipr-3d/kampa-sever.mjs';

describe('OSM 28702005 – staničení a rozšíření', () => {
  const tile = readFileSync(new URL('../../public/data/world/t_-2_0.bin', import.meta.url));
  const { length, frame } = route(decodeTile(tile).roads);

  it('umístí vrchol DI ze S-JTSK vpravo od osy, bez přenosu jeho kóty', () => {
    const { ds, n } = frame(0).relative(local([-743737.63, -1042928.82]));
    expect(ds).toBeCloseTo(1.901, 3);
    expect(n).toBeCloseTo(0.186, 3);
    expect(length).toBeCloseTo(12.977, 3);
  });

  it('B + 4 a B + 8 leží na různých úsecích předpolí', () => {
    const a = frame(length + 4), b = frame(length + 8);
    expect(a.relative(b.at(0)).n).not.toBeCloseTo(0, 2);
    expect(a.relative(a.at(-6)).n).toBeCloseTo(-6);
    expect(() => frame(length + 10)).toThrow();
  });

  it('nepropojí prstence, nevymyslí z průniku výšku a nezačne mimo plochu', () => {
    const e = -743740, y = -1042920;
    const ring = (a, b) => [[a, -2], [b, -2], [b, 2], [a, 2], [a, -2]].map(([x, z]) => [e + x, y + z, 189]);
    const [x, z] = local([e, y]);
    const normal = { relative: ([u, v]) => ({ n: u - x, ds: v - z }) };
    const outer = ring(-12, 4), hole = ring(-10, -8);
    const { left, right } = borders([outer, hole], normal);
    expect(left.n).toBeLessThan(-6);
    expect(left.vertices).toEqual([hole[1], hole[2]]);
    expect(left).not.toHaveProperty('h');
    expect(left.xy).toHaveLength(2);
    expect(right.n).toBeGreaterThan(3);
    expect(borders([outer, ring(-1, 1)], normal)).toBeNull();
    expect(() => borders([outer.slice(1)], normal)).toThrow();
  });
});

describe('Povrch není koruna zdi, terén ani dopočet', () => {
  const rings = [[[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]], [[3, 3], [4, 3], [4, 4], [3, 4], [3, 3]]];
  const p = { source: 'ok', xy: [2, 1], h: 188.53, cls: 17 };

  it('oddělí úrovně i ve stejném XY, vynechá syntetické, zadržené a neplatné body', () => {
    const ground = { ...p, cls: 2, h: 185 };
    const other = [{ synthetic: 1 }, { withheld: 1 }, { h: 0 }, { h: NaN }, { cls: 9 }, { cls: 6 },
      { xy: [-1, 2] }, { xy: [3.5, 3.5] }].map(fields => ({ ...p, ...fields }));
    expect(select([p, ground, ...other], rings, true)).toEqual([p]);
    expect(select([p, ground, ...other], rings, false)).toEqual([ground]);
  });

  it('buňka DSM musí ležet celá uvnitř, včetně odstupu od otvoru', () => {
    expect(inside([2.5, 3.5], rings)).toBe(true);
    const cells = [[0.5, 1.5], [2.5, 3.5], [2.5, 1.5]].map(xy => ({ source: 'dsm', xy, h: 189 }));
    expect(select(cells, rings, true)).toEqual([cells[2]]);
  });

  it('nepřenese třídu OK na 1G a vrátí skutečný nejbližší bod, nikoli průměr', () => {
    const laser = { ...p, source: 'laser', cls: 6 };
    const other = { ...laser, xy: [1, 1], h: 188.69 };
    const kept = select([other, laser, { ...laser, cls: 17 }], rings, true);
    expect(observations(kept, [2.25, 1])).toEqual({
      count: 2, min: 188.53, max: 188.69, nearest: { xy: [2, 1], h: 188.53, distance: 0.25 },
    });
    expect(observations([], [2, 1])).toBeNull();
  });
});
