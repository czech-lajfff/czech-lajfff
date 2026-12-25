import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, selectAcrossTiles, sheetsFor, tileWindow,
  N08_FIRST_SLOT, N08_LIMITS, N08_TILES,
} from '../../tools/ipr-3d/p10-n08-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N08 · Praha 10, oddíl p10-08', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 42400–42655', () => {
    expect(N08_TILES).toEqual([[10, 4], [9, 6], [11, 0], [11, 1]]);
    expect(N08_FIRST_SLOT).toBe(42400);
    expect(N08_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [10, 5], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p10-08/);
  });

  it('přesně ověřuje listy každého okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['10/4', ['54-3', '55-2', '55-3']],
      ['9/6', ['55-3']],
      ['11/0', ['54-1', '54-2', '55-1', '55-2']],
      ['11/1', ['54-2', '55-2']],
    ]);
    for (const tile of N08_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([10, 4])).toEqual([4900, 1900, 5600, 2600]);
    expect(() => sheetsFor([10, 5])).toThrow(/nepatří oddílu p10-08/);
  });

  it('slotuje souvisle podle dlaždic a pořadí vybraných záznamů', () => {
    expect(assignSlots([
      entry('late', [11, 1], 2), entry('early-b', [10, 4], 1), entry('early-a', [10, 4], 3),
    ]).map(row => [row.key, row.slot])).toEqual([
      ['early-b', 42400], ['early-a', 42401], ['late', 42402],
    ]);
  });

  it('počítá ΔLOD0 a ΔLOD1 zvlášť a rezervuje 64 trojúhelníků LOD1 na každou dlaždici', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0', [10, 4], 4, 1100, 400), entry('lod1', [10, 4], 3, 400, 1100),
      entry('separate-tile', [9, 6], 2, 1500, 1800), entry('over-lod0', [10, 4], 1, 600, 0),
      entry('over-lod1', [10, 4], 0.5, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'separate-tile']);
    expect(result.triangles.get('10/4')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('9/6')).toEqual({ lod0: 1500, lod1: 1800, max: 1800 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([42400, 42401, 42402]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu i 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [10, 4], 1)], () => ({
      tiles: new Map([['t_10_4.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [10, 4], 1)], () => ({
      tiles: new Map([['t_10_4.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [10, 4], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, [10, 4], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(42400);
    expect(full.selected.at(-1).slot).toBe(42527);
    expect(full.blocked.size).toBe(2);
  });
});
