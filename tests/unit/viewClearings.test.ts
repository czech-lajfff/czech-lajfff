import { expect, it, vi } from 'vitest';
import type { TileData } from '../../src/data/types';
import { KIND } from '../../src/world/treeKinds';
import { toLocal } from '../../src/geo/proj';
import { plantTile } from '../../src/world/planting';
import { treeCountAtDensity } from '../../src/world/treeDensity';
import * as clearings from '../../src/world/viewClearings';

it('průhled je omezený na výsek louky Riegrových sadů', () => {
  const has = (lat: number, lon: number) => clearings.inViewClearing(...toLocal(lat, lon));
  expect(has(50.079714, 14.440258)).toBe(true); // horní hrana
  expect(has(50.079910, 14.439302)).toBe(true); // svah pod druhou cestou
  expect(has(50.080002, 14.439422)).toBe(false); // severní koruna, která nesmí zmizet
  expect(has(50.0805, 14.44025)).toBe(false);   // severní část parku
  expect(has(50.07955, 14.43905)).toBe(false); // jižní okraj parku
  expect(has(50.0803, 14.43842)).toBe(false);  // za koncem průhledu
});

const upperSouth = toLocal(50.079584, 14.440196).map(Math.fround);
const upperNorth = toLocal(50.079811, 14.440375).map(Math.fround);

it('hranice je otevřená: vrchol a bod přesně na hraně patří okolní výsadbě', () => {
  const x = (upperSouth[0] + upperNorth[0]) / 2, z = (upperSouth[1] + upperNorth[1]) / 2;
  expect(clearings.inViewClearing(x - 0.1, z)).toBe(true);
  expect(clearings.inViewClearing(x, z)).toBe(false);
  expect(clearings.inViewClearing(x + 0.1, z)).toBe(false);
  expect(clearings.inViewClearing(upperSouth[0], upperSouth[1])).toBe(false);
  // Na opačné straně by samotný pointInRing mohl bod na hraně zahrnout.
  const westA = toLocal(50.080056, 14.439141).map(Math.fround);
  const westB = toLocal(50.079950, 14.439029).map(Math.fround);
  const westX = (westA[0] + westB[0]) / 2, westZ = (westA[1] + westB[1]) / 2;
  expect(clearings.inViewClearing(westX - 0.1, westZ)).toBe(false);
  expect(clearings.inViewClearing(westX, westZ)).toBe(false);
  expect(clearings.inViewClearing(westX + 0.1, westZ)).toBe(true);
});

it('vynechá jen procedurální výsadbu uvnitř; mapované stromy uvnitř i na hraně a plot zachová', () => {
  const [x, z] = toLocal(50.079714, 14.440258);
  const F = Float32Array.from.bind(Float32Array);
  const tile: TileData = {
    tx: 2, tz: 1, buildings: [], roads: [], rails: [], pois: [],
    areas: [{ id: 1, k: 'park', p: F([x - 130, z - 120, x + 40, z - 120, x + 40, z + 50, x - 130, z + 50]) }],
    trees: F([x, z, ...upperSouth]), treeInfo: F([KIND.lipa, 12, KIND.javor, 9]),
    hedges: F([x - 5, z, x + 5, z, 1.6, KIND.plot]),
  };
  const plant = () => plantTile(tile, 500, () => 80, () => false)!;
  const mask = vi.spyOn(clearings, 'inViewClearing').mockReturnValue(false);
  const base = plant();
  mask.mockRestore();
  const actual = plant();
  const instances = ({ count, matrices, infos }: typeof base) => Array.from({ length: count }, (_, i) => ({
    matrix: [...matrices.subarray(i * 16, (i + 1) * 16)],
    info: [...infos.subarray(i * 3, (i + 1) * 3)],
  }));
  const all = instances(base), retained = instances(actual);
  const keep = ({ matrix }: (typeof all)[number], i: number) => i < base.fixed ||
    !clearings.inViewClearing(matrix[12], matrix[14]);
  expect(actual.fixed).toBe(3);
  expect(retained[1].matrix[12]).toBe(upperSouth[0]);
  expect(retained[1].matrix[14]).toBe(upperSouth[1]);
  expect(actual.count).toBeLessThan(base.count);
  expect(actual.count).toBeGreaterThan(actual.fixed);
  expect(retained).toEqual(all.filter(keep));
  for (const density of [0, 0.4, 0.75, 0.999, 1]) {
    const before = treeCountAtDensity(base.count, base.fixed, density);
    const after = treeCountAtDensity(actual.count, actual.fixed, density, actual.clearings);
    expect(retained.slice(0, after)).toEqual(all.slice(0, before).filter(keep));
  }
});
