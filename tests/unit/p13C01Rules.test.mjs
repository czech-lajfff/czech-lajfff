import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, C01_FIRST_SLOT, C01_LIMITS, C01_TILES, C01_WALL_REJECTIONS, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p13-c01-rules.mjs';

const entry = (key, tile, benefitPerCost = 1, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('C01 · Praha 13, oddíl p13-01', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 46240–46495', () => {
    expect(C01_TILES).toEqual([[-11, 8], [-12, 7], [-11, 9]]);
    expect(C01_FIRST_SLOT).toBe(46240);
    expect(C01_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [-10, 8]);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p13-01/);
  });

  it('ověřuje přesný výběr listů pro každé okno včetně stometrového lemu', () => {
    expect(tileWindow([-11, 8])).toEqual([-5600, 3900, -4900, 4600]);
    expect(tileWindow([-12, 7])).toEqual([-6100, 3400, -5400, 4100]);
    expect(tileWindow([-11, 9])).toEqual([-5600, 4400, -4900, 5100]);
    for (const tile of C01_TILES) {
      const sheets = sheetsFor(tile);
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(sheetsFor([-11, 8])).toEqual(['59-3']);
    expect(sheetsFor([-12, 7])).toEqual(['59-2', '59-3']);
    expect(sheetsFor([-11, 9])).toEqual(['59-3']);
    expect(() => sheetsFor([-10, 8])).toThrow(/nepatří oddílu p13-01/);
  });

  it('řadí sloty souvisle podle dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('south', [-11, 9]), entry('middle', [-12, 7]), entry('north', [-11, 8]), entry('north2', [-11, 8]),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['north', 46240], ['north2', 46241], ['middle', 46242], ['south', 46243],
    ]);
  });

  it('ponechá na náhradní geometrii ověřený problém stěny IPR', () => {
    expect(C01_WALL_REJECTIONS.get(10983101)).toMatch(/ipr-gables\.test\.ts.*LOD0 index 801, LOD1 index 630/);
  });

  it('počítá LOD0 a LOD1 zvlášť po dlaždicích a drží rezervu 64 tris pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a0', [-11, 8], 4, 1100, 400), entry('b0', [-12, 7], 3, 400, 1100),
      entry('over-lod0', [-11, 8], 2, 901, 0), entry('over-lod1', [-12, 7], 1, 0, 837),
      entry('independent', [-11, 9], 0.5, 1200, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a0', 'b0', 'independent']);
    expect(result.triangles.get('-11/8')).toEqual({ lod0: 1100, lod1: 400, max: 1100 });
    expect(result.triangles.get('-12/7')).toEqual({ lod0: 400, lod1: 1100, max: 1100 });
    expect(result.triangles.get('-11/9')).toEqual({ lod0: 1200, lod1: 1936, max: 1936 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2001/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([46240, 46241, 46242]);
  });

  it('hlídá BIN, fragmenty, oddíl i nejvýše 128 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [-11, 8])], () => ({
      tiles: new Map([['t_-11_8.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-11, 8])], () => ({
      tiles: new Map([['t_-11_8.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-11, 8])], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, C01_TILES[i % C01_TILES.length], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(46240);
    expect(full.selected.at(-1).slot).toBe(46367);
    expect(full.blocked.size).toBe(2);
  });
});
