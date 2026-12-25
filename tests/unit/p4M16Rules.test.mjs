import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, dropTail, LOD1_MARGIN, M16_FIRST_SLOT, M16_LIMITS, M16_TILES, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m16-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

 describe('M16 · Praha 4, oddíl p4-16', () => {
  it('omezuje výběr na přidělené dlaždice a začátek bloku 45728–45983', () => {
    expect(M16_TILES).toEqual([[8, 10], [9, 10], [10, 9]]);
    expect(M16_FIRST_SLOT).toBe(45728);
    expect(M16_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [7, 10], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-16/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['8/10', [3900, 4900, 4600, 5600]], ['9/10', [4400, 4900, 5100, 5600]],
      ['10/9', [4900, 4400, 5600, 5100]],
    ]);
    for (const tile of M16_TILES) {
      const label = tile.join('/'), bounds = expected.get(label);
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(['55-4']);
      expect(buildingSheetSources({ tile, bounds, sheets: sheetsFor(tile) }).map(s => s.sheet)).toEqual(['55-4']);
      expect(() => buildingSheetSources({ tile, bounds, sheets: [] })).toThrow();
      expect(() => buildingSheetSources({ tile, bounds, sheets: ['55-3', '55-4'] })).toThrow();
    }
    expect(() => sheetsFor([9, 9])).toThrow(/nepatří oddílu p4-16/);
  });

  it('přiděluje sloty souvisle od 45728 v pořadí dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('last', [10, 9], 1), entry('first', [8, 10], 3), entry('middle', [9, 10], 2),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['first', 45728], ['middle', 45729], ['last', 45730],
    ]);
  });

  it('po překročení měřeného limitu odebere konec pořadí dané dlaždice a znovu souvisle přečísluje sloty', () => {
    const selected = assignSlots([
      entry('a1', [8, 10], 3), entry('b', [9, 10], 2), entry('a2', [8, 10], 1),
      entry('c', [10, 9], .5),
    ]);
    const { kept, removed } = dropTail(selected, [8, 10], 1);
    expect(removed.map(row => row.key)).toEqual(['a2']);
    expect(kept.map(row => [row.key, row.slot])).toEqual([
      ['a1', 45728], ['b', 45729], ['c', 45730],
    ]);
    expect(() => dropTail(kept, [8, 10], 2)).toThrow(/nelze odebrat/);
  });

  it('počítá LOD0 a LOD1 odděleně na každé dlaždici a ponechá rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a0', [8, 10], 4, 1100, 400), entry('a1', [8, 10], 3, 400, 1100),
      entry('a2-over', [8, 10], 2, 600, 0), entry('b', [9, 10], 1, 1500, 1936),
      entry('b-over', [9, 10], .5, 0, 1),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a0', 'a1', 'b']);
    expect(result.triangles.get('8/10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('9/10')).toEqual({ lod0: 1500, lod1: 1936, max: 1936 });
    expect(result.blocked.get('a2-over')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('b-over')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([45728, 45729, 45730]);
  });

  it('hlídá BIN, fragmenty, gzip oddílu a limit 128 objektů', () => {
    const bin = selectAcrossTiles([entry('bin', [8, 10], 1)], () => ({
      tiles: new Map([['t_8_10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [8, 10], 1)], () => ({
      tiles: new Map([['t_8_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [8, 10], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, [8, 10], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(45728);
    expect(full.selected.at(-1).slot).toBe(45855);
    expect(full.blocked.size).toBe(2);
  });
});
