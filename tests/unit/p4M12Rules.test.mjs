import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M12_FIRST_SLOT, M12_LIMITS, M12_TILES, selectAcrossTiles,
  sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m12-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

 describe('M12 · Praha 4, čtyři dlaždice', () => {
  it('používá výhradně dlaždice oddílu a souvislý blok 42912–43167', () => {
    expect(M12_TILES).toEqual([[-2, 11], [1, 11], [2, 11], [5, 10]]);
    expect(M12_FIRST_SLOT).toBe(42912);
    expect(M12_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(LOD1_MARGIN).toBe(64);
    expect(() => assignSlots([entry('wrong', [3, 11], 1)])).toThrow(/nepatří oddílu p4-12/);
  });

  it('ověřuje přesné listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['-2/11', ['57-4']], ['1/11', ['56-4', '57-4']],
      ['2/11', ['56-4', '57-4']], ['5/10', ['56-4']],
    ]);
    for (const tile of M12_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([-2, 11])).toEqual([-1100, 5400, -400, 6100]);
    expect(tileWindow([5, 10])).toEqual([2400, 4900, 3100, 5600]);
    expect(() => sheetsFor([3, 11])).toThrow(/nepatří oddílu p4-12/);
  });

  it('přiděluje sloty souvisle podle dlaždic a pořadí ve výběru', () => {
    const assigned = assignSlots([
      entry('b', [1, 11], 3), entry('a', [-2, 11], 2), entry('d', [5, 10], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['a', 42912], ['b', 42913], ['d', 42914],
    ]);
  });

  it('počítá LOD0/LOD1 samostatně na každé dlaždici a ponechává rezervu 64 tris', () => {
    const result = selectAcrossTiles([
      entry('a', [-2, 11], 4, 1100, 400), entry('b', [-2, 11], 3, 400, 1100),
      entry('over0', [-2, 11], 2, 600, 0), entry('over1', [-2, 11], 1, 0, 437),
      entry('other', [1, 11], .5, 1900, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other']);
    expect(result.triangles.get('-2/11')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('1/11')).toEqual({ lod0: 1900, lod1: 1936, max: 1936 });
    expect(result.blocked.get('over0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([42912, 42913, 42914]);
  });

  it('hlídá BIN, fragmenty, oddíl a celý 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [-2, 11], 1)], () => ({
      tiles: new Map([['t_-2_11.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);
    const fragments = selectAcrossTiles([entry('fragment', [-2, 11], 1)], () => ({
      tiles: new Map([['t_-2_11.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);
    const part = selectAcrossTiles([entry('part', [-2, 11], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, M12_TILES[i % 4], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(42912);
    expect(full.selected.at(-1).slot).toBe(43039);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
