import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, O01_FIRST_SLOT, O01_LIMITS, O01_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p9-o01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('O01 · Praha 9, p9-01', () => {
  it('omezuje výběr na čtyři přidělené dlaždice a blok 39584–39839', () => {
    expect(O01_TILES).toEqual([[9, -4], [9, -5], [10, -3], [10, -4]]);
    expect(O01_FIRST_SLOT).toBe(39584);
    expect(O01_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [11, -4], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p9-01/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['9/-4', ['54-0', '54-1', '55-0', '55-1']],
      ['9/-5', ['54-0', '55-0']],
      ['10/-3', ['54-1', '55-1']],
      ['10/-4', ['54-0', '54-1', '55-0', '55-1']],
    ]);
    for (const tile of O01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(tileWindow(tile)).toEqual([tile[0] * 500 - 100, tile[1] * 500 - 100,
        tile[0] * 500 + 600, tile[1] * 500 + 600]);
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([9, -6])).toThrow(/nepatří oddílu p9-01/);
    expect(() => buildingSheetSources({ tile: [9, -5], bounds: tileWindow([9, -5]), sheets: ['54-0'] }))
      .toThrow(/chybí list IPR 55-0/);
  });

  it('řadí sloty souvisle podle dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('later', [10, -4], 1), entry('first', [9, -4], 2), entry('middle', [9, -5], 3),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([['first', 39584], ['middle', 39585], ['later', 39586]]);
  });

  it('počítá LOD0 a LOD1 odděleně a drží rezervu 64 tris na každé dlaždici', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a0', [9, -4], 4, 1100, 400), entry('a1', [9, -4], 3, 400, 1100),
      entry('b0', [9, -5], 2, 600, 1000), entry('too0', [9, -4], 1, 600, 0),
      entry('too1', [9, -5], .5, 0, 1000),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a0', 'a1', 'b0']);
    expect(result.triangles.get('9/-4')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('9/-5')).toEqual({ lod0: 600, lod1: 1000, max: 1000 });
    expect(result.blocked.get('too0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('too1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([39584, 39585, 39586]);
  });

  it('hlídá počet objektů na dlaždici, sloty, BIN, fragmenty a 48 KiB oddílu', () => {
    const many = Array.from({ length: 129 }, (_, i) => entry(i + 1, [9, -4], 130 - i));
    const capped = selectAcrossTiles(many, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.selected[0].slot).toBe(39584);
    expect(capped.selected.at(-1).slot).toBe(39711);
    expect(capped.blocked.get(129)).toMatch(/limit 128 objektů dlaždice 9\/\-4/);

    const bin = selectAcrossTiles([entry('bin', [9, -4], 1)], () => ({
      tiles: new Map([['t_9_-4.bin', { binGzip: 16 * 1024 + 1, fragments: 0, objects: 1 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);
    const fragments = selectAcrossTiles([entry('fragment', [9, -4], 1)], () => ({
      tiles: new Map([['t_9_-4.bin', { binGzip: 10, fragments: 9, objects: 1 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);
    const part = selectAcrossTiles([entry('part', [9, -4], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
    const total = selectAcrossTiles(Array.from({ length: 257 }, (_, i) => entry(`t${i}`, O01_TILES[i % 4], 257 - i)), fits);
    expect(total.selected).toHaveLength(256);
    expect(total.selected[0].slot).toBe(39584);
    expect(total.selected.at(-1).slot).toBe(39839);
  });
});
