import { expect, it } from 'vitest';
import { hedgehogPoint, squirrelPerch } from '../../src/city/faunaSiteLogic';

const park = {
  id: 7812,
  k: 'park' as const,
  p: [0, 0, 30, 0, 30, 30, 0, 30],
  holes: [[12, 12, 18, 12, 18, 18, 12, 18]],
};

it('vybere opakovatelný bod ježka uvnitř parku, mimo díru i nevhodné plochy', () => {
  const point = hedgehogPoint(park);
  expect(point).toEqual(hedgehogPoint(park));
  expect(point).toBeDefined();
  expect(point!.x).toBeGreaterThan(0);
  expect(point!.x).toBeLessThan(30);
  expect(point!.z).toBeGreaterThan(0);
  expect(point!.z).toBeLessThan(30);
  expect(point!.x > 12 && point!.x < 18 && point!.z > 12 && point!.z < 18).toBe(false);
  expect(hedgehogPoint({ ...park, k: 'grass' })).toBeUndefined();
  expect(hedgehogPoint({ ...park, p: [0, 0, 2, 0, 2, 20, 0, 20] })).toBeUndefined();
});

it('umístí veverku na nejbližší vysoký kmen v parku, ne do díry ani mimo dosah', () => {
  const positions = [
    [6, 6, 71, 8],
    [14, 14, 71, 12], // výplň dvoru v díře
    [4, 5, 71, 3], // nízký stromek
    [45, 45, 71, 10], // daleko
  ];
  const matrices = new Float32Array(positions.length * 16), infos = new Float32Array(positions.length * 3);
  positions.forEach(([x, z, y, height], i) => {
    matrices[i * 16 + 12] = x;
    matrices[i * 16 + 13] = y;
    matrices[i * 16 + 14] = z;
    infos[i * 3 + 2] = height;
  });
  const trees = { matrices, infos, count: positions.length, fixed: positions.length };
  const perch = squirrelPerch(trees, [park], 5.8, 6.1);
  expect(perch).toMatchObject({ x: 6, z: 6, y: 71, height: 8 });
  expect(perch?.yaw).toBeCloseTo(Math.atan2(-0.2, 0.1));
  expect(squirrelPerch(trees, [{ ...park, k: 'grass' }], 5.8, 6.1)).toBeUndefined();
  expect(squirrelPerch(trees, [park], 0, 0, 2)).toBeUndefined();
});
