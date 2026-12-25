import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M05_FIRST_SLOT, M05_LIMITS, M05_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m05-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M05 · Praha 4, oddíl p4-05', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 38304–38559', () => {
    expect(M05_TILES).toEqual([[4, 7], [2, 8], [3, 8], [5, 7]]);
    expect(M05_FIRST_SLOT).toBe(38304);
    expect(M05_LIMITS).toEqual({ objectsPerTile: 128, slots: 256, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [4, 8], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-05/);
    expect(assignSlots([entry('a', [4, 7], 1), entry('b', [2, 8], 1)])
      .map(row => [row.key, row.slot])).toEqual([['a', 38304], ['b', 38305]]);
  });

  it('přesně ověřuje všechny listy oken včetně stometrového lemu', () => {
    const expected = new Map([
      ['4/7', { bounds: [1900, 3400, 2600, 4100], sheets: ['56-3'] }],
      ['2/8', { bounds: [900, 3900, 1600, 4600], sheets: ['56-3', '57-3'] }],
      ['3/8', { bounds: [1400, 3900, 2100, 4600], sheets: ['56-3'] }],
      ['5/7', { bounds: [2400, 3400, 3100, 4100], sheets: ['56-3'] }],
    ]);
    for (const tile of M05_TILES) {
      const label = `${tile[0]}/${tile[1]}`, { bounds, sheets } = expected.get(label);
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([4, 8])).toThrow(/nepatří oddílu p4-05/);
  });

  it('počítá LOD0 a LOD1 zvlášť a rezervuje 64 trojúhelníků LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0', [4, 7], 4, 1100, 400), entry('lod1', [4, 7], 3, 400, 1100),
      entry('over-lod0', [4, 7], 2, 600, 0), entry('over-lod1', [4, 7], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1']);
    expect(result.triangles.get('4/7')).toEqual({ objects: 2, lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('uplatní limity nezávisle na každé dlaždici a sdílený limit oddílu', () => {
    const many = Array.from({ length: 130 }, (_, i) => entry(i, [4, 7], 130 - i));
    const tileCap = selectAcrossTiles(many, fits);
    expect(tileCap.selected).toHaveLength(128);
    expect(tileCap.selected.at(-1).slot).toBe(38431);
    expect([...tileCap.blocked.values()].every(value => /128 objektů/.test(value))).toBe(true);

    const across = Array.from({ length: 130 }, (_, i) => entry(i, i % 2 ? [2, 8] : [3, 8], 130 - i));
    expect(selectAcrossTiles(across, fits).selected).toHaveLength(130);
    const full = selectAcrossTiles(Array.from({ length: 260 }, (_, i) =>
      entry(i, M05_TILES[i % M05_TILES.length], 260 - i)), fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(M05_FIRST_SLOT);
    expect(full.selected.at(-1).slot).toBe(38559);
  });

  it('hlídá BIN, fragmenty a 48 KiB oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [4, 7], 1)], () => ({
      tiles: new Map([['t_4_7.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [4, 7], 1)], () => ({
      tiles: new Map([['t_4_7.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [4, 7], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
