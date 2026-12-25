import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N11_FIRST_SLOT, N11_LIMITS, N11_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n11-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N11 · Praha 10, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 45216–45471', () => {
    expect(N11_TILES).toEqual([[11, 6], [10, 8], [11, 7], [11, 8]]);
    expect(N11_FIRST_SLOT).toBe(45216);
    expect(N11_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [10, 7], 1)])).toThrow(/nepatří oddílu p10-11/);
    expect(assignSlots([entry('second', [10, 8], 1), entry('first', [11, 6], 1)])
      .map(row => [row.key, row.slot])).toEqual([['first', 45216], ['second', 45217]]);
    const max = Array.from({ length: 256 }, (_, i) => entry(i, N11_TILES[i % 4], 1));
    expect(assignSlots(max).at(-1).slot).toBe(45471);
    expect(() => assignSlots([...max, entry(257, [11, 6], 1)])).toThrow(/blok 256 slotů/);
  });

  it('vybírá přesné listy IPR pro celé okno se stometrovým lemem', () => {
    const expected = new Map([
      ['11/6', ['54-3', '55-3']], ['10/8', ['55-3', '55-4']],
      ['11/7', ['54-3', '55-3']], ['11/8', ['54-3', '54-4', '55-3', '55-4']],
    ]);
    for (const tile of N11_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([11, 6])).toEqual([5400, 2900, 6100, 3600]);
    expect(tileWindow([10, 8])).toEqual([4900, 3900, 5600, 4600]);
    expect(tileWindow([11, 8])).toEqual([5400, 3900, 6100, 4600]);
    expect(() => sheetsFor([11, 5])).toThrow(/nepatří oddílu p10-11/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const rows = assignSlots([
      entry('d', [11, 8], 1), entry('b', [10, 8], 3),
      entry('c', [11, 7], 2), entry('a', [11, 6], 4),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['a', 45216], ['b', 45217], ['c', 45218], ['d', 45219],
    ]);
  });

  it('počítá LOD0 i LOD1 samostatně pro každou dlaždici a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [11, 6], 5, 1100, 400), entry('b', [11, 6], 4, 400, 1100),
      entry('over-lod0', [11, 6], 3, 600, 0), entry('over-lod1', [11, 6], 0, 0, 437),
      entry('other-tile', [10, 8], 2, 1900, 1900), entry('other-tile-over', [10, 8], 1, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('11/6')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('10/8')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.blocked.get('other-tile-over')).toMatch(/rezerva LOD1 64/);
    expect(result.selected.map(row => row.slot)).toEqual([45216, 45217, 45218]);
  });

  it('hlídá 128 objektů na dlaždici, BIN, fragmenty, oddíl a celý blok slotů', () => {
    const many = Array.from({ length: 129 }, (_, i) => entry(`a${i}`, [11, 6], 1000 - i));
    const capped = selectAcrossTiles(many, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.get('a128')).toMatch(/limit 128 objektů dlaždice 11\/6/);

    const blockedBin = selectAcrossTiles([entry('bin', [11, 6], 1)], () => ({
      tiles: new Map([['t_11_6.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(blockedBin.selected).toHaveLength(0);
    expect(blockedBin.blocked.get('bin')).toMatch(/limit BIN/);

    const blockedFragments = selectAcrossTiles([entry('fragment', [11, 6], 1)], () => ({
      tiles: new Map([['t_11_6.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(blockedFragments.selected).toHaveLength(0);
    expect(blockedFragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const blockedPart = selectAcrossTiles([entry('part', [11, 6], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(blockedPart.selected).toHaveLength(0);
    expect(blockedPart.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const block = Array.from({ length: 258 }, (_, i) => entry(i, N11_TILES[i % 4], 1000 - i));
    const full = selectAcrossTiles(block, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected.at(-1).slot).toBe(45471);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
