import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M11_FIRST_SLOT, M11_LIMITS, M11_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m11-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M11 · Praha 4, čtyři dlaždice', () => {
  it('používá jen přidělené dlaždice a souvislý blok slotů 41888–42143', () => {
    expect(M11_TILES).toEqual([[4, 10], [-1, 11], [0, 11], [6, 9]]);
    expect(M11_FIRST_SLOT).toBe(41888);
    expect(M11_LIMITS).toEqual({ slots: 256, tileObjects: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(LOD1_MARGIN).toBe(64);
    expect(() => assignSlots([entry('wrong', [5, 10], 1)])).toThrow(/nepatří oddílu p4-11/);
  });

  it('ověřuje přesnou úplnou sadu listů pro každé okno se stometrovým lemem', () => {
    const expected = new Map([
      ['4/10', ['56-4']], ['-1/11', ['57-4']], ['0/11', ['57-4']],
      ['6/9', ['55-3', '55-4', '56-3', '56-4']],
    ]);
    for (const tile of M11_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      const sheets = expected.get(label);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(sheets);
    }
    expect(tileWindow([4, 10])).toEqual([1900, 4900, 2600, 5600]);
    expect(tileWindow([-1, 11])).toEqual([-600, 5400, 100, 6100]);
    expect(() => sheetsFor([7, 9])).toThrow(/nepatří oddílu p4-11/);
  });

  it('přiřazuje sloty souvisle po dlaždicích oddílu', () => {
    const selected = assignSlots([
      entry('d', [6, 9], 1), entry('b', [-1, 11], 3), entry('a', [4, 10], 2),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['a', 41888], ['b', 41889], ['d', 41890],
    ]);
  });

  it('počítá LOD0 a LOD1 samostatně po dlaždicích a drží rezervu LOD1 64', () => {
    const result = selectAcrossTiles([
      entry('lod0', [4, 10], 4, 1100, 400), entry('lod1', [4, 10], 3, 400, 1100),
      entry('other-tile', [-1, 11], 2, 1900, 1900),
      entry('over-lod0', [4, 10], 1, 600, 0), entry('over-lod1', [-1, 11], .5, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('4/10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-1/11')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([41888, 41889, 41890]);
  });

  it('hlídá 128 objektů na dlaždici, BIN, fragmenty, oddíl a blok 256 slotů', () => {
    const objects = Array.from({ length: 129 }, (_, i) => entry(`tile-${i}`, [4, 10], 129 - i));
    const capped = selectAcrossTiles(objects, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.get('tile-128')).toMatch(/limit 128 objektů dlaždice 4\/10/);

    const bin = selectAcrossTiles([entry('bin', [4, 10], 1)], () => ({
      tiles: new Map([['t_4_10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [4, 10], 1)], () => ({
      tiles: new Map([['t_4_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [4, 10], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 300 }, (_, i) => entry(i, M11_TILES[i % 4], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(41888);
    expect(full.selected.at(-1).slot).toBe(42143);
    expect(full.blocked.size).toBe(44);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
