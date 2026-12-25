import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, footprintCoveredBySheets, LOD1_MARGIN, M01_BOUNDARY_SHA256, M01_FIRST_SLOT,
  M01_LIMITS, M01_TILES, rectangleCoveredByExtents, selectAcrossTiles, sheetsFor,
  SHEET_COVERAGE_MARGIN_M, tileWindow,
} from '../../tools/ipr-3d/p4-m01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key) || 1, benefitPerCost, areaM2: benefitPerCost,
  lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M01 · Praha 4, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a blok 36256–36511', () => {
    const bbox = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/bbox-streams.json', import.meta.url), 'utf8'));
    expect(bbox.districts.find(district => district.districtCode === 500119)?.boundarySha256)
      .toBe(M01_BOUNDARY_SHA256);
    expect(M01_TILES).toEqual([[2, 5], [-1, 6], [0, 6], [3, 5]]);
    expect(M01_FIRST_SLOT).toBe(36256);
    expect(M01_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [2, 5], 1);
    wrong.tile = [4, 5];
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-01/);
    expect(() => sheetsFor([4, 5])).toThrow(/nepatří oddílu p4-01/);
  });

  it('ověřuje přesné listy celého okna dlaždice se stometrovým lemem', () => {
    const expected = new Map([
      ['2/5', ['56-2', '56-3']], ['-1/6', ['57-2', '57-3']],
      ['0/6', ['57-2', '57-3']], ['3/5', ['56-2', '56-3']],
    ]);
    for (const tile of M01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([2, 5])).toEqual([900, 2400, 1600, 3100]);
    expect(tileWindow([-1, 6])).toEqual([-600, 2900, 100, 3600]);
    expect(tileWindow([0, 6])).toEqual([-100, 2900, 600, 3600]);
    expect(tileWindow([3, 5])).toEqual([1400, 2400, 2100, 3100]);
  });

  it('kontroluje celé pokrytí obálkou/sjednocením, ne jen průnik půdorysu', () => {
    expect(SHEET_COVERAGE_MARGIN_M).toBe(100);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 5, 10], [5, 0, 10, 10]])).toBe(true);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 6, 10], [5, 0, 9, 10]])).toBe(false);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 4, 10], [6, 0, 10, 10]])).toBe(false);
    expect(footprintCoveredBySheets([1250, 2750, 1251, 2750, 1250, 2751], ['56-2', '56-3'])).toBe(true);
    expect(footprintCoveredBySheets([3500, 2750, 3501, 2750, 3500, 2751], ['56-2', '56-3'])).toBe(false);
    expect(() => footprintCoveredBySheets([0, 0, 1, 0, 0, 1], [], 100)).toThrow(/výběr listů/);
  });

  it('přiřazuje souvislé sloty podle pořadí dlaždic oddílu', () => {
    const selected = assignSlots([
      entry('b', [3, 5], 3), entry('c', [2, 5], 2), entry('d', [-1, 6], 1), entry('e', [0, 6], 0.5),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['c', 36256], ['d', 36257], ['e', 36258], ['b', 36259],
    ]);
  });

  it('počítá LOD0 a LOD1 samostatně a drží rezervu 64 trojúhelníků pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0', [2, 5], 4, 1100, 400), entry('lod1', [2, 5], 3, 400, 1100),
      entry('other-tile', [3, 5], 2.5, 1900, 1900), entry('over-lod0', [2, 5], 2, 600, 0),
      entry('over-lod1', [2, 5], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('2/5')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('3/5')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([36256, 36257, 36258]);
  });

  it('hlídá objektový limit dlaždice, BIN, fragmenty, oddíl a celý blok slotů', () => {
    const objects = selectAcrossTiles(Array.from({ length: 129 }, (_, i) =>
      entry(`obj-${i}`, [2, 5], 129 - i)), fits);
    expect(objects.selected).toHaveLength(128);
    expect(objects.blocked.size).toBe(1);
    expect(objects.blocked.get('obj-128')).toMatch(/limit 128 objektů dlaždice 2\/5/);

    const bin = selectAcrossTiles([entry('bin', [2, 5], 1)], () => ({
      tiles: new Map([['t_2_5.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [2, 5], 1)], () => ({
      tiles: new Map([['t_2_5.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [2, 5], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 260 }, (_, i) => entry(`tile-${i}`, M01_TILES[i % 4], 260 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(36256);
    expect(full.selected.at(-1).slot).toBe(36511);
    expect(full.blocked.size).toBe(4);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
