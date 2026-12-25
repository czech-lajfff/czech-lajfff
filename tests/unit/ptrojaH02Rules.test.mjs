import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, H02_FIRST_SLOT, H02_LIMITS, H02_TILES, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/ptroja-h02-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('H02 · Praha-Troja, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 37536–37791', () => {
    expect(H02_TILES).toEqual([[-1, -8], [0, -8], [-2, -8], [-3, -8]]);
    expect(H02_FIRST_SLOT).toBe(37536);
    expect(H02_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [1, -8], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu ptroja-02/);
  });

  it('vybírá přesně listy, které protínají okno včetně lemu 100 m', () => {
    const expected = new Map([
      ['-1/-8', ['26-9', '27-9']], ['0/-8', ['26-9']],
      ['-2/-8', ['27-9']], ['-3/-8', ['27-9']],
    ]);
    for (const tile of H02_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([-1, -8])).toEqual([-600, -4100, 100, -3400]);
    expect(tileWindow([0, -8])).toEqual([-100, -4100, 600, -3400]);
    expect(tileWindow([-2, -8])).toEqual([-1100, -4100, -400, -3400]);
    expect(tileWindow([-3, -8])).toEqual([-1600, -4100, -900, -3400]);
    expect(() => sheetsFor([1, -8])).toThrow(/nepatří oddílu ptroja-02/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const selected = assignSlots([
      entry('d', [-3, -8], 1), entry('b', [0, -8], 3), entry('c', [-2, -8], 2),
      entry('a', [-1, -8], 4), entry('e', [-1, -8], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['a', 37536], ['e', 37537], ['b', 37538], ['c', 37539], ['d', 37540],
    ]);
  });

  it('hlídá ΔLOD0 a ΔLOD1 zvlášť pro každou dlaždici, s rezervou 64 pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [-1, -8], 5, 1100, 400), entry('b', [-1, -8], 4, 400, 1100),
      entry('over-lod0', [-1, -8], 3, 600, 0), entry('over-lod1', [-1, -8], 2, 0, 437),
      entry('other-tile', [0, -8], 1, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('-1/-8')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('0/-8')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([37536, 37537, 37538]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu i 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [-1, -8], 1)], () => ({
      tiles: new Map([['t_-1_-8.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-1, -8], 1)], () => ({
      tiles: new Map([['t_-1_-8.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-1, -8], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, H02_TILES[i % H02_TILES.length], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(37536);
    expect(full.selected.at(-1).slot).toBe(37663);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
