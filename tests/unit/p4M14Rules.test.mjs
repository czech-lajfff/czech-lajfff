import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M14_FIRST_SLOT, M14_LIMITS, M14_TILES,
  M14_REJECTIONS, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m14-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M14 · Praha 4, tři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 43936–44063', () => {
    expect(M14_TILES).toEqual([[6, 10], [5, 11], [8, 9]]);
    expect(M14_FIRST_SLOT).toBe(43936);
    expect(LOD1_MARGIN).toBe(64);
    expect(M14_REJECTIONS.get(61598523)).toMatch(/ipr-gables.*indexy 90 LOD0, 99 LOD1/);
    expect(M14_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [6, 9], 1)])).toThrow(/nepatří oddílu p4-14/);
  });

  it('vybírá přesně listy oken včetně stometrového lemu', () => {
    const expected = new Map([
      ['6/10', ['55-4', '56-4']], ['5/11', ['56-4']], ['8/9', ['55-3', '55-4']],
    ]);
    for (const tile of M14_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([6, 10])).toEqual([2900, 4900, 3600, 5600]);
    expect(tileWindow([5, 11])).toEqual([2400, 5400, 3100, 6100]);
    expect(tileWindow([8, 9])).toEqual([3900, 4400, 4600, 5100]);
    expect(() => sheetsFor([7, 10])).toThrow(/nepatří oddílu p4-14/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu, pak pořadí výběru', () => {
    const selected = assignSlots([
      entry('b', [5, 11], 3), entry('c', [6, 10], 2), entry('d', [8, 9], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['c', 43936], ['b', 43937], ['d', 43938],
    ]);
  });

  it('počítá ΔLOD0 a ΔLOD1 odděleně a drží rezervu 64 tris pro LOD1', () => {
    const result = selectAcrossTiles([
      entry('a', [6, 10], 4, 1100, 400),
      entry('b', [6, 10], 3, 400, 1100),
      entry('c', [6, 10], 2, 600, 0),
      entry('d', [5, 11], 1, 0, 1937),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b']);
    expect(result.triangles.get('6/10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('d')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([43936, 43937]);
  });

  it('hlídá BIN, fragmenty, oddíl a 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [8, 9], 1)], () => ({
      tiles: new Map([['t_8_9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [8, 9], 1)], () => ({
      tiles: new Map([['t_8_9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [8, 9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, M14_TILES[i % M14_TILES.length], 200 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected.every(row => row.slot >= 43936 && row.slot <= 44063)).toBe(true);
    expect(full.selected.at(-1).slot).toBe(44063);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
