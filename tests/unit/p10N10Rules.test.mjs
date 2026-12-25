import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N10_FIRST_SLOT, N10_LIMITS, N10_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n10-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N10 · Praha 10, čtyři dlaždice', () => {
  it('používá výhradně dlaždice oddílu p10-10 a sloty od 44192', () => {
    expect(N10_TILES).toEqual([[10, 6], [11, 4], [11, 5], [10, 7]]);
    expect(N10_FIRST_SLOT).toBe(44192);
    expect(LOD1_MARGIN).toBe(64);
    expect(N10_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024 });
    expect(() => assignSlots([entry(0, [10, 5], 1)])).toThrow(/nepatří oddílu p10-10/);
  });

  it('vyžaduje úplné listy IPR pro okno včetně stometrového lemu', () => {
    const expected = new Map([
      ['10/6', ['55-3']],
      ['11/4', ['54-2', '54-3', '55-2', '55-3']],
      ['11/5', ['54-3', '55-3']],
      ['10/7', ['55-3']],
    ]);
    const windows = new Map([
      ['10/6', [4900, 2900, 5600, 3600]],
      ['11/4', [5400, 1900, 6100, 2600]],
      ['11/5', [5400, 2400, 6100, 3100]],
      ['10/7', [4900, 3400, 5600, 4100]],
    ]);
    for (const tile of N10_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(tileWindow(tile)).toEqual(windows.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([9, 6])).toThrow(/nepatří oddílu p10-10/);
  });

  it('přiděluje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const selected = assignSlots([
      entry('b', [11, 4], 3), entry('c', [10, 6], 2), entry('d', [10, 7], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['c', 44192], ['b', 44193], ['d', 44194],
    ]);
  });

  it('počítá LOD0 a LOD1 zvlášť pro každou dlaždici s rezervou 64', () => {
    const result = selectAcrossTiles([
      entry('a', [10, 6], 4, 1100, 400),
      entry('b', [10, 6], 3, 400, 1100),
      entry('c', [10, 6], 1, 600, 0),
      entry('d', [11, 4], 2, 1900, 1900),
      entry('e', [11, 4], 1, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'd']);
    expect(result.triangles.get('10/6')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('11/4')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('e')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([44192, 44193, 44194]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu i 128slotový limit', () => {
    const blockedBin = selectAcrossTiles([entry('bin', [10, 6], 1)], () => ({
      tiles: new Map([['t_10_6.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(blockedBin.selected).toHaveLength(0);
    expect(blockedBin.blocked.get('bin')).toMatch(/limit BIN/);

    const blockedFragments = selectAcrossTiles([entry('fragment', [10, 6], 1)], () => ({
      tiles: new Map([['t_10_6.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(blockedFragments.selected).toHaveLength(0);
    expect(blockedFragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const blockedPart = selectAcrossTiles([entry('part', [10, 6], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(blockedPart.selected).toHaveLength(0);
    expect(blockedPart.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, N10_TILES[i % 4], 200 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected.every(row => row.slot >= 44192 && row.slot <= 44319)).toBe(true);
    expect(full.selected.at(-1).slot).toBe(44319);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
