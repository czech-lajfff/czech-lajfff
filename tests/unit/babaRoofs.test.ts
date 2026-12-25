import { describe, expect, it } from 'vitest';
import { BABA_ESTIMATED_HEIGHT, BABA_VILLAS } from '../../src/data/babaColony';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { readFileSync } from 'node:fs';
import type { BuildingRec, TerrainData } from '../../src/data/types';
import { sampleHeight } from '../../src/world/heightfield';
import { applyRoofHeights } from '../../src/world/roofHeights';
import { buildingStyle, facadeRoofHeight } from '../../src/world/buildingGeometry';
import { publishedHeights } from '../lib/roof-heights';

const read = (file: string) => Uint8Array.from(readFileSync(`public/data/${file}`)).buffer;
const terrain = decodeTerrain(read('terrain.bin')) as TerrainData;
const buildings = [-6, -5].flatMap(tx => [-7, -6].flatMap(tz => decodeTile(read(`world/t_${tx}_${tz}.bin`)).buildings as BuildingRec[]));
const osm = new Map(buildings.map(b => [b.id, b.h]));
applyRoofHeights(buildings, publishedHeights(), terrain.waterLevelAsl, (x, z) => sampleHeight(terrain, x, z));
const villas = buildings.filter(b => BABA_VILLAS.has(b.id));

describe('vily výstavní kolonie Baba', () => {
  it('jsou v dlaždicích všechny a mají plochou střechu', () => {
    expect(villas).toHaveLength(33);
    for (const b of villas) {
      const style = buildingStyle(b);
      expect([style.kind, style.roofShape, facadeRoofHeight(b as never, style)], String(b.id)).toEqual(['interwar', 'flat', 0]);
    }
  });

  it('bez kóty mají odhad, který je mediánem vil s kótou, 51304557 nechává výšku z OSM', () => {
    const measured = villas.filter(b => b.fixedTop).map(b => b.h).sort((a, b) => a - b), n = measured.length;
    expect(n).toBeGreaterThan(15);
    expect(BABA_ESTIMATED_HEIGHT).toBeCloseTo((measured[(n - 1) >> 1] + measured[n >> 1]) / 2, 1);
    const rest = villas.filter(b => !b.fixedTop), guessed = rest.filter(b => b.id !== 51304557);
    expect(guessed.length).toBeGreaterThan(0);
    expect(osm.get(51304557)).toBe(10.2);
    expect([127519676, 127519872, 51304562].map(id => osm.get(id))).toEqual([15.2, 17.8, 20]);
    for (const b of rest) expect(b.h, String(b.id)).toBe(guessed.includes(b) ? BABA_ESTIMATED_HEIGHT : osm.get(b.id));
  });

  it('kóta má před odhadem přednost, tvar střechy z OSM před plochou', () => {
    const p = [0, 0, 10, 0, 10, 10, 0, 10], id = 51300533;
    const list = [{ id, h: 4.3, p }] as { id: number; h: number; p: number[]; fixedTop?: true; rise?: number }[];
    applyRoofHeights(list, new Map([[id, [208, 1.5]]]), 200, () => 0);
    expect(list[0]).toMatchObject({ h: 8, rise: 1.5, fixedTop: true });
    expect(buildingStyle({ ...list[0], roof: 'gabled' }).roofShape).toBe('gabled');
  });

  it('opakované použití na uložený LOD, který nenese rise, tvar střechy nezmění', () => {
    const ids = [51300651, 51304561, 127519369, 127519872, 51300533];
    const list = buildings.filter(b => ids.includes(b.id)).map(b => ({ ...b, rise: undefined, fixedTop: undefined }));
    expect(list).toHaveLength(5);
    applyRoofHeights(list, publishedHeights(), terrain.waterLevelAsl, (x, z) => sampleHeight(terrain, x, z));
    for (const b of list) {
      const first = buildings.find(f => f.id === b.id)!;
      expect([b.h, b.rise, buildingStyle(b).roofShape], String(b.id)).toEqual([BABA_ESTIMATED_HEIGHT, undefined, buildingStyle(first).roofShape]);
    }
  });

  it('jiné domy zůstávají bez odhadu', () => {
    const other = buildings.filter(b => !b.fixedTop && !BABA_VILLAS.has(b.id) && ![51300651, 51304561, 127519369].includes(b.id));
    expect(other.length).toBeGreaterThan(100);
    for (const b of other) expect(b.h).toBe(osm.get(b.id));
  });
});
