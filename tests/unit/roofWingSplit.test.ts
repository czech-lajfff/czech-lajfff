import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeLod, decodeTerrain, decodeTile, encodeLod, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { ringArea } from '../../src/core/util';
import { buildLodGeometry, buildTileGeometry, facadeRoofHeight, packWalkableRoofFaces, type GeoArrays } from '../../src/world/buildingGeometry';
import { drawnDoors } from '../../src/world/doorFronts';
import { sampleHeight } from '../../src/world/heightfield';
import { placeHouseNumbers } from '../../src/world/houseNumberLayout';
import { splitWingEdge } from '../../src/world/roofWings';
import { raise, roofAsl } from '../lib/roof-heights';

const world = (file: string) => unpackWorldSync(readFileSync('public/data/world/' + file));
const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
const lod = decodeLod(world('lod.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);

function seamFaces(geo: GeoArrays, id: number) {
  const faces: number[][] = [];
  for (let i = 0; i < geo.index.length; i += 3) {
    const [a, b, c] = Array.from(geo.index.subarray(i, i + 3), k => k * 3);
    if (Math.abs(geo.normal[a + 1]) > 1e-4) continue;
    if ([b, c].every(v => splitWingEdge(id, geo.position[a], geo.position[a + 2], geo.position[v], geo.position[v + 2]))) {
      faces.push([a, b, c].map(v => geo.position[v + 1]));
    }
  }
  return faces;
}

function pitchedFaces(geo: GeoArrays, eave: number) {
  const faces: string[] = [];
  for (let i = 0; i < geo.index.length; i += 3) {
    const offsets = Array.from(geo.index.subarray(i, i + 3), k => k * 3);
    if (geo.normal[offsets[0] + 1] <= 0 || offsets.some(v => geo.position[v + 1] < eave - 0.001)) continue;
    faces.push(offsets.map(v => Array.from(geo.position.subarray(v, v + 3), n => n.toFixed(3)).join(',')).sort().join(';'));
  }
  return faces.sort();
}

it.each([
  [48708919, 0, -4, 221.3, 240.8, 0, '620', '13'],
  [49728534, 3, 5, 217.6, 230.5, 4.5, '234', '8'],
] as const)('dům %i má v detailu a LOD dvě střechy se společnou stěnou a jedním vstupem', (id, tx, tz, lowAsl, highAsl, rise, red, blue) => {
  const tile = decodeTile(world(`t_${tx}_${tz}.bin`));
  const originalIndex = tile.buildings.findIndex(b => b.id === id);
  const original = tile.buildings[originalIndex];
  const parts = raise([{ ...original }], terrain);
  const distant = raise(lod.tiles.find(t => t.tx === tx && t.tz === tz)!.buildings.filter(b => b.id === id).map(b => ({ ...b })), terrain);
  const copied = decodeLod(encodeLod({ tiles: [{ tx, tz, buildings: distant }] })).tiles[0].buildings;
  for (const pair of [parts, distant, raise(copied, terrain)]) {
    expect(pair).toHaveLength(2);
    raise(pair, terrain);
    expect(pair).toHaveLength(2);
    expect(pair.map(b => b.rise)).toEqual([0, rise]);
    expect(roofAsl(pair[0], terrain)).toBeCloseTo(lowAsl, 1);
    expect(roofAsl(pair[1], terrain)).toBeCloseTo(highAsl, 1);
  }
  const area = (p: ArrayLike<number>) => Math.abs(ringArea(p));
  expect(parts.reduce((sum, b) => sum + area(b.p), 0)).toBeCloseTo(area(original.p), 1);
  const placed = parts.map(rec => ({
    rec,
    base: Math.min(...Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1]))),
    top: roofAsl(rec, terrain) - terrain.waterLevelAsl,
    streetHeight: height,
  }));
  const near = buildTileGeometry(placed, () => false)!;
  const low = placed[0].top, high = placed[1].top;
  expect(facadeRoofHeight(placed[1].rec)).toBeCloseTo(rise, 3);
  const faces = seamFaces(near, id);
  expect(faces).toHaveLength(2);
  expect(Math.min(...faces.flat())).toBeCloseTo(low, 3);
  expect(Math.max(...faces.flat())).toBeCloseTo(high - facadeRoofHeight(placed[1].rec), 3);
  expect(placed.flatMap(drawnDoors)).toHaveLength(1);
  const records = (tile.houseNumbers ?? []).filter(a => a.building === originalIndex).map(a => ({ ...a, building: 0 }));
  expect(placeHouseNumbers(records, placed).map(p => p.text)).toEqual([red, blue]);
  if (rise) {
    const roof = packWalkableRoofFaces(placed)!;
    let projectedArea = 0;
    for (let i = 0; i < roof.length; i += 9) {
      projectedArea += area([roof[i], roof[i + 2], roof[i + 3], roof[i + 5], roof[i + 6], roof[i + 8]]);
    }
    expect(projectedArea).toBeCloseTo(area(parts[1].p), 1);
    const atTop = new Set(Array.from({ length: roof.length / 3 }, (_, i) => roof.subarray(i * 3, i * 3 + 3))
      .filter(v => Math.abs(v[1] - high) < 0.01).map(v => `${v[0].toFixed(2)},${v[2].toFixed(2)}`));
    expect([...atTop].sort()).toEqual(['1534.31,2788.16', '1536.05,2775.81']);
  }

  for (const pair of [distant, copied]) {
    const far = buildLodGeometry(pair.map(b => ({ b, base: roofAsl(b, terrain) - terrain.waterLevelAsl - b.h, tx, tz })), height, true, undefined, undefined, true)!;
    const seam = seamFaces(far, id);
    expect(seam).toHaveLength(2);
    expect(Math.min(...seam.flat()) + terrain.waterLevelAsl).toBeCloseTo(lowAsl, 1);
    if (rise) expect(pitchedFaces(far, high - rise)).toEqual(pitchedFaces(near, high - rise));
  }
});
