import { expect, it } from 'vitest';
import type { AreaRec, BuildingRec, RoadRec, TileData } from '../../src/data/types';
import { buildLangweilModel, selectLangweilBuildings } from '../../src/attractions/langweilModel';

const building = (id: number, x: number, z: number, size: number, h = 18): BuildingRec => ({
  id,
  p: new Float32Array([x, z, x + size, z, x + size, z + size, x, z + size]),
  h,
});

const tile = (buildings: BuildingRec[], roads: RoadRec[] = []): TileData => ({
  tx: 0, tz: 0, buildings, roads, rails: [], areas: [], pois: [],
  trees: new Float32Array(), treeInfo: new Float32Array(), hedges: new Float32Array(),
});

it('selects unique, substantial Old Town footprints inside the display bounds', () => {
  const first = tile([building(1, -8, -8, 12), building(2, 20, 20, 1), building(3, 500, 500, 30)]);
  const duplicate = tile([building(1, -8, -8, 12)]);
  expect(selectLangweilBuildings([first, duplicate]).map(({ id }) => id)).toEqual([1]);
});

it('merges tile footprints, streets, and clipped water into a small vertex-coloured LOD mesh', () => {
  const road: RoadRec = { id: 21, w: 8, t: 'residential', p: new Float32Array([-20, 0, 20, 0]) };
  const lake: AreaRec = { id: 31, k: 'water', p: new Float32Array([-400, -30, 400, -30, 400, 30, -400, 30]) };
  const result = buildLangweilModel([tile([building(1, -8, -8, 12)], [road])], [lake], 1.2);
  try {
    expect(result.stats.buildings).toBe(1);
    expect(result.stats.roads).toBe(1);
    expect(result.stats.waterBodies).toBe(1);
    expect(result.stats.triangles).toBeGreaterThan(8);
    expect(result.stats.triangles).toBe(result.geometry.getAttribute('position').count / 3);
    expect(result.geometry.getAttribute('color').count).toBe(result.geometry.getAttribute('position').count);
    expect(result.geometry.boundingBox).not.toBeNull();
    expect(result.geometry.boundingBox!.min.x).toBeGreaterThan(-2);
    expect(result.geometry.boundingBox!.max.x).toBeLessThan(2);
  } finally {
    result.geometry.dispose();
  }
});
