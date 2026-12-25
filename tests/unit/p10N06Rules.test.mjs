import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N06_FIRST_SLOT, N06_LIMITS, N06_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n06-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N06 · Praha 10, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 39840–40095', () => {
    expect(N06_TILES).toEqual([[9, 3], [9, 4], [10, 0], [10, 1]]);
    expect(N06_FIRST_SLOT).toBe(39840);
    expect(N06_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [9, 2], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p10-06/);
    expect(assignSlots([entry('first', [9, 3], 1), entry('last', [10, 1], 1)])
      .map(row => row.slot)).toEqual([39840, 39841]);
    const max = Array.from({ length: 256 }, (_, i) => entry(i, N06_TILES[i % 4], 1));
    expect(assignSlots(max).at(-1).slot).toBe(40095);
    expect(() => assignSlots([...max, entry(257, [9, 3], 1)])).toThrow(/blok 256 slotů/);
  });

  it('vybírá přesné listy IPR pro celé okno se stometrovým lemem', () => {
    const expected = new Map([
      ['9/3', ['55-2']], ['9/4', ['55-2', '55-3']],
      ['10/0', ['54-1', '54-2', '55-1', '55-2']], ['10/1', ['54-2', '55-1', '55-2']],
    ]);
    for (const tile of N06_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([9, 3])).toEqual([4400, 1400, 5100, 2100]);
    expect(tileWindow([10, 1])).toEqual([4900, 400, 5600, 1100]);
    expect(() => sheetsFor([9, 2])).toThrow(/nepatří oddílu p10-06/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const rows = assignSlots([
      entry('b', [9, 4], 3), entry('c', [9, 3], 2), entry('d', [10, 1], 1), entry('e', [10, 0], .5),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['c', 39840], ['b', 39841], ['e', 39842], ['d', 39843],
    ]);
  });

  it('počítá LOD0 i LOD1 samostatně pro každou dlaždici a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [9, 3], 5, 1100, 400), entry('b', [9, 3], 4, 400, 1100),
      entry('over-lod0', [9, 3], 3, 600, 0), entry('over-lod1', [9, 3], 0, 0, 437),
      entry('other-tile', [9, 4], 2, 1900, 1900), entry('other-tile-over', [9, 4], 1, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('9/3')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('9/4')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.blocked.get('other-tile-over')).toMatch(/rezerva LOD1 64/);
    expect(result.selected.map(row => row.slot)).toEqual([39840, 39841, 39842]);
  });

  it('hlídá 128 objektů na dlaždici, BIN, fragmenty, oddíl a celý blok slotů', () => {
    const many = Array.from({ length: 129 }, (_, i) => entry(`a${i}`, [9, 3], 1000 - i));
    const capped = selectAcrossTiles(many, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.get('a128')).toMatch(/limit 128 objektů dlaždice 9\/3/);

    const blockedBin = selectAcrossTiles([entry('bin', [9, 3], 1)], () => ({
      tiles: new Map([['t_9_3.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(blockedBin.selected).toHaveLength(0);
    expect(blockedBin.blocked.get('bin')).toMatch(/limit BIN/);

    const blockedFragments = selectAcrossTiles([entry('fragment', [9, 3], 1)], () => ({
      tiles: new Map([['t_9_3.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(blockedFragments.selected).toHaveLength(0);
    expect(blockedFragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const blockedPart = selectAcrossTiles([entry('part', [9, 3], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(blockedPart.selected).toHaveLength(0);
    expect(blockedPart.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const block = Array.from({ length: 258 }, (_, i) => entry(i, N06_TILES[i % 4], 1000 - i));
    const full = selectAcrossTiles(block, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected.at(-1).slot).toBe(40095);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
