import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBatch } from '../../tools/ipr-3d/batches.mjs';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { krovakBounds, krovakToWgs } from '../../tools/ipr-3d/projection.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';
import {
  N10_FIRST_SLOT, N10_TILES, N10_WALL_REJECTIONS, selectAcrossTiles as selectN10,
} from '../../tools/ipr-3d/p2-n10-rules.mjs';
import { pointInDistrict as pointInT01, benefitPerCost as benefitT01 } from '../../tools/ipr-3d/p3-t01-rules.mjs';
import {
  benefitPerCost as benefitT02, envelopeCenter as centerT02, pointInDistrict as pointInT02,
  rankByBenefit as rankT02,
} from '../../tools/ipr-3d/p3-t02-rules.mjs';
import { benefitPerCost as benefitT06 } from '../../tools/ipr-3d/p3-t06-rules.mjs';
import { pointInDistrict as pointInT09, benefitPerCost as benefitT09 } from '../../tools/ipr-3d/p3-t09-rules.mjs';
import { benefitPerCost as benefitT11 } from '../../tools/ipr-3d/p3-t11-rules.mjs';
import { benefitPerCost as benefitT14 } from '../../tools/ipr-3d/p3-t14-rules.mjs';
import { benefitPerCost as benefitT15 } from '../../tools/ipr-3d/p3-t15-rules.mjs';
import {
  benefitPerCost as benefitT17, envelopeCenter as centerT17, pointInDistrict as pointInT17,
} from '../../tools/ipr-3d/p3-t17-rules.mjs';
import { coveredBySheetUnion, footprintInSheets as footprintP5R02 } from '../../tools/ipr-3d/p5-r02-rules.mjs';
import { boundsCoveredBySheetExtents } from '../../tools/ipr-3d/p5-r03-rules.mjs';
import { envelopeCoveredBySheets as envelopeP5R05 } from '../../tools/ipr-3d/p5-r05-rules.mjs';
import { boundsCoveredByUnion } from '../../tools/ipr-3d/p5-r08-rules.mjs';
import { withinSheetCoverage } from '../../tools/ipr-3d/p5-r10-rules.mjs';
import {
  hasDrawCallExclusion, hasGeometryExclusion, tileQuadrant,
} from '../../tools/ipr-3d/p5-r11-rules.mjs';
import { R12_REJECTIONS } from '../../tools/ipr-3d/p5-r12-rules.mjs';
import {
  footprintWithinSheets as footprintP5R16, sheetsFor as sheetsP5R16,
} from '../../tools/ipr-3d/p5-r16-rules.mjs';
import {
  coveredBySheetEnvelopes as coveredP5R21, R21_SHEET_MARGIN_M,
} from '../../tools/ipr-3d/p5-r21-rules.mjs';
import { footprintWithinSheets as footprintP5R23 } from '../../tools/ipr-3d/p5-r23-rules.mjs';
import { coveredBySheets as coveredP6Q03 } from '../../tools/ipr-3d/p6-q03-rules.mjs';
import {
  footprintWithinSheets as footprintP6Q06, sheetsFor as sheetsP6Q06,
} from '../../tools/ipr-3d/p6-q06-rules.mjs';
import { isBoxCoveredByExtents } from '../../tools/ipr-3d/p6-q10-rules.mjs';
import { envelopeCoveredBySheets as envelopeP6Q12 } from '../../tools/ipr-3d/p6-q12-rules.mjs';
import { footprintWithinSheets as footprintP6Q16 } from '../../tools/ipr-3d/p6-q16-rules.mjs';
import { extentUnionContains } from '../../tools/ipr-3d/p6-q19-rules.mjs';
import {
  coveredBySheetEnvelopes as coveredP7U01, sheetsFor as sheetsU01, tileWindow as windowU01,
} from '../../tools/ipr-3d/p7-u01-rules.mjs';
import { footprintInsideSheets } from '../../tools/ipr-3d/p7-u03-rules.mjs';
import { coveredBySheets as coveredP7U04 } from '../../tools/ipr-3d/p7-u04-rules.mjs';
import { footprintWithinSheets as footprintP7U05 } from '../../tools/ipr-3d/p7-u05-rules.mjs';
import { footprintWithinDefinedSheets } from '../../tools/ipr-3d/p7-u08-rules.mjs';
import { footprintWithinWindow } from '../../tools/ipr-3d/p8-v21-rules.mjs';
import { footprintInSheets as footprintP8V23 } from '../../tools/ipr-3d/p8-v23-rules.mjs';
import {
  sheetBoundsCover, sheetsFor as sheetsV26, tileWindow as windowV26, V26_TILES,
} from '../../tools/ipr-3d/p8-v26-rules.mjs';
import { footprintWithinSheets as footprintP8V27 } from '../../tools/ipr-3d/p8-v27-rules.mjs';
import { V24_TILES, V24_FIRST_SLOT, sheetsFor as sheetsV24, tileWindow as windowV24 } from '../../tools/ipr-3d/p8-v24-rules.mjs';

const simpleDistrict = { type: 'Polygon', coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]] };
const tileKey = tile => `${tile[0]}/${tile[1]}`;

describe('Pravidla oddílů IPR, která se liší od společného výběru', () => {
  it('zachovává geometrii MČ, střed obálky a nezávislé ocenění LODů', () => {
    for (const contains of [pointInT01, pointInT09]) {
      expect(contains([1, 1], simpleDistrict)).toBe(true);
      expect(contains([3, 1], simpleDistrict)).toBe(false);
    }
    const districtWithHole = { type: 'Polygon', coordinates: [
      [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
      [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
    ] };
    expect(centerT02([0, 0, 10, 0, 10, 20, 0, 20])).toEqual([5, 10]);
    expect(pointInT02([2, 2], districtWithHole)).toBe(true);
    expect(pointInT02([4, 5], districtWithHole)).toBe(false);
    expect(pointInT02([0, 5], districtWithHole)).toBe(true);
    expect(centerT17([0, 1, 4, 1, 4, 5, 0, 5])).toEqual([2, 3]);
    expect(pointInT17([2, 2], districtWithHole)).toBe(true);
    expect(pointInT17([5, 5], districtWithHole)).toBe(false);
    expect(benefitT01({ areaM2: 100, gzipBytes: 100, lod0Triangles: 500, lod1Triangles: 1200 })).toBeGreaterThan(0);
    expect(rankT02([
      { key: 3, benefitPerCost: 1, areaM2: 1, osmId: 3 },
      { key: 1, benefitPerCost: 3, areaM2: 3, osmId: 1 },
      { key: 2, benefitPerCost: 2, areaM2: 2, osmId: 2 },
    ]).map(row => row.key)).toEqual([1, 2, 3]);
    expect(benefitT02({ areaM2: 100, gzipBytes: 8192, cameraTriangles: 1000 })).toBe(200);
    expect(benefitT06({ areaM2: 100, gzipBytes: 1024, maxLodTriangles: 1200 })).toBeCloseTo(100 / 0.6);
    expect(benefitT09({ areaM2: 100, gzipBytes: 100, lod0Triangles: 500, lod1Triangles: 1200 })).toBeGreaterThan(0);
    expect(benefitT11({ areaM2: 1000, gzipBytes: 0, lod0Triangles: 1500, lod1Triangles: 100 })).toBeCloseTo(1000 / 0.75);
    expect(benefitT14({ areaM2: 1600, gzipBytes: 100, cameraTriangles: 1600 })).toBe(2000);
    expect(benefitT15({ areaM2: 1000, gzipBytes: 0, lod0Triangles: 1500, lod1Triangles: 100 })).toBeCloseTo(1000 / 0.75);
    expect(benefitT17({ areaM2: 100, gzipBytes: 16 * 1024, cameraTriangles: 2000 })).toBe(100);
    expect(benefitT17({ areaM2: 100, gzipBytes: 0, cameraTriangles: 0 })).toBe(12800);
  });

  it('ponechá vydané sloty N10 a přidává nové až za nejvyšší slot', () => {
    const [t33, t34, t24] = N10_TILES;
    const entry = (key, tile, benefitPerCost, cameraTriangles = 10) => ({
      key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, cameraTriangles,
    });
    const kept = [
      { ...entry(1, t33, 1, 500), slot: N10_FIRST_SLOT },
      { ...entry(2, t34, 1, 10), slot: N10_FIRST_SLOT + 1 },
      { ...entry(3, t24, 1, 10), slot: N10_FIRST_SLOT + 2 },
    ];
    const fits = () => ({ tiles: new Map(), partGzip: 0 });
    const { selected, blocked } = selectN10([
      ...kept, entry(4, t33, 9, 1400), entry(5, t33, 8, 200), entry(6, t24, 7, 10),
    ], fits, undefined, undefined, undefined, kept);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      [1, N10_FIRST_SLOT], [2, N10_FIRST_SLOT + 1], [3, N10_FIRST_SLOT + 2],
      [4, N10_FIRST_SLOT + 3], [6, N10_FIRST_SLOT + 4],
    ]);
    expect(blocked.get(5)).toMatch(/dlaždice 3\/3/);
    expect(N10_WALL_REJECTIONS.size).toBe(1);
    expect(N10_WALL_REJECTIONS.get(28253393)).toMatch(/stěna IPR leží vně fasády/);
  });

  it('zachovává tři jednotlivé výluky R11 a důvod odmítnutí R12', () => {
    expect(tileQuadrant([-3, 9], [-1100, 4800, -1090, 4810])).toBe(3);
    expect(hasDrawCallExclusion([-3, 9], [-1100, 4800, -1090, 4810])).toBe(true);
    expect(hasDrawCallExclusion([-3, 9], [-1300, 4800, -1290, 4810])).toBe(false);
    expect(hasDrawCallExclusion([-9, 4], [-4500, 2000, -4490, 2010])).toBe(false);
    expect(hasGeometryExclusion([-2, 9], 59584763)).toBe(true);
    expect(hasGeometryExclusion([-2, 9], 59584764)).toBe(false);
    expect(hasGeometryExclusion([-3, 9], 59584763)).toBe(false);
    expect(R12_REJECTIONS.get(50918732)).toMatch(/ipr-gables\.test\.ts/);
  });

  it('ponechá půdorys na náhradní geometrii, pokud jej úplně nepokrývá sjednocení listů', () => {
    const box = [0, 0, 10, 10];
    const adjacent = [[0, 0, 5, 10], [5, 0, 10, 10]];
    expect(coveredBySheetUnion(box, adjacent)).toBe(true);
    expect(coveredBySheetUnion(box, [[0, 0, 4.9, 10], [5.1, 0, 10, 10]])).toBe(false);
    expect(boundsCoveredBySheetExtents(box, [[-1, -1, 5, 11], [5, -1, 11, 11]])).toBe(true);
    expect(boundsCoveredBySheetExtents(box, [[-1, -1, 4, 11], [6, -1, 11, 11]])).toBe(false);
    expect(() => boundsCoveredBySheetExtents(box, [])).toThrow(/Neplatné obálky/);
    expect(envelopeP5R05(box, adjacent)).toBe(true);
    expect(envelopeP5R05(box, [[0, 0, 5, 10]])).toBe(false);
    expect(envelopeP5R05([1, 1, 4, 4], [[0, 0, 5, 5]])).toBe(true);
    expect(boundsCoveredByUnion(box, adjacent)).toBe(true);
    expect(boundsCoveredByUnion(box, [[0, 0, 5, 10], [5, 1, 10, 10]])).toBe(false);
    expect(boundsCoveredByUnion(box, [[0, 0, 9, 10]])).toBe(false);
    expect(withinSheetCoverage(box, adjacent)).toBe(true);
    expect(withinSheetCoverage(box, [[0, 0, 4, 10], [5, 0, 10, 10]])).toBe(false);
    expect(withinSheetCoverage(box, [[0, 0, 10, 9.99]])).toBe(false);
    expect(coveredP5R21(box, adjacent)).toBe(true);
    expect(coveredP5R21(box, [[0, 0, 4.9, 10], [5.1, 0, 10, 10]])).toBe(false);
    expect(coveredP5R21(box, [[0, 0, 10, 4.9], [0, 5.1, 10, 10]])).toBe(false);
    expect(R21_SHEET_MARGIN_M).toBe(100);
    expect(envelopeP6Q12([10, 10, 90, 90], [[0, 0, 50, 100], [50, 0, 100, 100]])).toBe(true);
    expect(envelopeP6Q12([10, 10, 90, 90], [[0, 0, 45, 100], [55, 0, 100, 100]])).toBe(false);
    expect(envelopeP6Q12([0, 0, 1, 1], [])).toBe(false);
    expect(extentUnionContains([0, 0, 20, 10], [[0, 0, 10, 10], [10, 0, 20, 10]])).toBe(true);
    expect(extentUnionContains([0, 0, 20, 10], [[0, 0, 9.9, 10], [10.1, 0, 20, 10]])).toBe(false);
    expect(extentUnionContains([0, 0, 20, 10], [[0, 0, 20, 9.9]])).toBe(false);
    expect(extentUnionContains([0, 0, 20, 10], [])).toBe(false);
    expect(isBoxCoveredByExtents(box, adjacent)).toBe(true);
    expect(isBoxCoveredByExtents(box, [[0, 0, 4, 10], [6, 0, 10, 10]])).toBe(false);
    expect(() => isBoxCoveredByExtents([0, 0, 0, 10], [[0, 0, 10, 10]])).toThrow(/Neplatná obálka/);
    expect(coveredP7U01(windowU01([1, -3]), sheetsU01([1, -3]))).toBe(true);
    expect(coveredP7U01(windowU01([-2, -6]), sheetsU01([-2, -6]))).toBe(true);
    expect(coveredP7U01(windowU01([-1, -6]), sheetsU01([-1, -6]))).toBe(true);
    expect(coveredP7U01(windowU01([-2, -6]), ['57-0'])).toBe(false);
    expect(coveredP7U01(windowU01([-1, -6]), ['56-0', '57-0'])).toBe(false);
  });

  it('ověřuje půdorysy proti listům, transformačním obálkám i oknu celé dlaždice', () => {
    const ring = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(footprintP5R02(ring, [krovakBounds([-100, -100, 110, 110])])).toBe(true);
    expect(footprintP5R02(ring, [krovakBounds([-90, -90, 100, 100])])).toBe(false);
    for (const tile of [[-8, 8], [-11, 4], [-5, 10], [-10, 6]]) {
      const x = tile[0] * 500 + 250, z = tile[1] * 500 + 250;
      const footprint = [x - 5, z - 5, x + 5, z - 5, x + 5, z + 5, x - 5, z + 5];
      expect(footprintP5R16(footprint, sheetsP5R16(tile))).toBe(true);
      expect(footprintP5R16([10000, 10000, 10010, 10000, 10010, 10010], ['59-2'])).toBe(false);
    }
    expect(() => footprintP5R16([0, 0], ['59-2'])).toThrow(/Neplatný půdorys/);
    expect(footprintP5R23([-4810, 5070, -4808, 5070, -4808, 5072], [-10, 10])).toBe(true);
    expect(footprintP5R23([-4200, 5700, -4198, 5700, -4198, 5702], [-10, 10])).toBe(false);
    expect(coveredP6Q03(Float32Array.from([-2200, -1750, -2190, -1750, -2190, -1740]), ['57-0', '58-0'])).toBe(true);
    expect(coveredP6Q03([9000, 9000, 9010, 9000, 9010, 9010], ['57-0', '58-0'])).toBe(false);
    for (const tile of [[-7, -3], [-5, -6], [-6, -5], [-4, -7]]) {
      const center = [tile[0] * 500 + 250, tile[1] * 500 + 250];
      const points = [center[0] - 10, center[1] - 10, center[0] + 10, center[1] - 10,
        center[0] + 10, center[1] + 10, center[0] - 10, center[1] + 10];
      expect(footprintP6Q06(points, sheetsP6Q06(tile))).toBe(true);
    }
    expect(footprintP6Q06([10000, 10000, 10010, 10000, 10010, 10010], ['58-0'])).toBe(false);
    expect(footprintP6Q16([-4751, -2251, -4749, -2251, -4749, -2249, -4751, -2249], [-10, -5])).toBe(true);
    expect(footprintP6Q16([-5050, -2550, -4450, -2550, -4450, -1950, -5050, -1950], [-10, -5])).toBe(false);
    expect(footprintInsideSheets([1400, -2700, 1410, -2700, 1410, -2710], ['56-0'])).toBe(true);
    expect(footprintInsideSheets([1400, -2700, 1410, -2700, 1410, -2710], ['55-0'])).toBe(false);
    expect(footprintInsideSheets([1000, -3200, 1010, -3200, 1010, -3210], ['56-0'])).toBe(false);
    expect(coveredP7U04([-742300, -1041700, -741400, -1040900], ['56-0'])).toBe(true);
    expect(coveredP7U04([-742250, -1040100, -741800, -1039800], ['56-0', '57-0'])).toBe(false);
    expect(coveredP7U04([-742515, -1040200, -742500, -1040100], ['56-0', '57-0'])).toBe(true);
    const inside = new Float32Array([2200, -1800, 2300, -1800, 2300, -1700, 2200, -1700]);
    const outside = new Float32Array([2500, -1500, 2600, -1500, 2600, -1400, 2500, -1400]);
    expect(footprintP7U05(krovakBounds, inside, ['55-0', '56-0', '56-1'])).toBe(true);
    expect(footprintP7U05(krovakBounds, outside, ['55-0', '56-0', '56-1'])).toBe(false);
    const identity = bounds => bounds;
    expect(footprintWithinDefinedSheets([3, -4], [-742508 + 101, -1042035 + 101, -739991 - 101, -1039998 - 101], identity)).toBe(true);
    expect(footprintWithinDefinedSheets([3, -4], [-739991 - 99, -1042035 + 100, -739991 - 98, -1042035 + 101], identity)).toBe(false);
    expect(footprintWithinWindow([1500, -3900, 1510, -3900, 1510, -3890, 1500, -3890], [1400, -4100, 2100, -3400])).toBe(true);
    expect(footprintWithinWindow([1500, -3900, 2110, -3900, 2110, -3890, 1500, -3890], [1400, -4100, 2100, -3400])).toBe(false);
    for (const tile of V26_TILES) {
      const sheets = sheetsV26(tile);
      const sources = buildingSheetSources({ tile, bounds: windowV26(tile), sheets });
      expect(sources.filter(source => source.sheet.includes('-8') || source.sheet.includes('-9'))
        .every(source => source.stem.startsWith('BD3_Krav'))).toBe(true);
      expect(sheetBoundsCover(krovakBounds(windowV26(tile)), sheets)).toBe(true);
    }
    expect(sheetBoundsCover([-750000, -1050000, -749000, -1049000], ['25-9'])).toBe(false);
    expect(footprintP8V27([1745, -4755, 1755, -4745], [3, -10])).toBe(true);
    expect(footprintP8V27([4245, -3755, 4255, -3745], [8, -8])).toBe(true);
    expect(footprintP8V27([245, -5255, 255, -5245], [0, -11])).toBe(true);
    expect(footprintP8V27([745, -3755, 755, -3745], [1, -8])).toBe(true);
    expect(footprintP8V27([4495, -3805, 4505, -3795], [3, -10])).toBe(false);
    const localFootprint = (east, north) => {
      const [lat, lon] = krovakToWgs(east, north);
      const [x, z] = toLocal(lat, lon);
      return [x - 10, z - 10, x + 10, z - 10, x + 10, z + 10, x - 10, z + 10];
    };
    expect(footprintP8V23(localFootprint(-744000, -1037000), ['27-8'])).toBe(true);
    expect(footprintP8V23(localFootprint(-740000, -1037000), ['27-8'])).toBe(false);
  });

  it('ponechává dávky V24 přesné a bez souboru pro dlaždici bez vydaných střech', () => {
    const ranges = new Map([
      ['1/-10', [20328, 20408]], ['1/-9', [20409, 20436]], ['6/-11', [20437, 20455]],
    ]);
    for (const tile of V24_TILES.slice(0, 3)) {
      const label = tileKey(tile), name = `t_${tile[0]}_${tile[1]}.json`;
      const batch = parseBatch(name, JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/${name}`, import.meta.url), 'utf8')));
      expect(batch.tile).toEqual(tile);
      expect(batch.bounds).toEqual(windowV24(tile));
      expect(batch.sheets).toEqual(sheetsV24(tile));
      expect(batch.buildings[0].slot).toBe(ranges.get(label)[0]);
      expect(batch.buildings.at(-1).slot).toBe(ranges.get(label)[1]);
      expect(batch.buildings).toHaveLength(ranges.get(label)[1] - ranges.get(label)[0] + 1);
    }
    expect(V24_FIRST_SLOT).toBe(20328);
    expect(() => readFileSync(new URL('../../tools/ipr-3d/batches/t_-4_-10.json', import.meta.url))).toThrow();
  });
});
