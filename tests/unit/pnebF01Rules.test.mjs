import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, F01_FIRST_SLOT, F01_LIMITS, F01_TILES, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/pneb-f01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('F01 · Praha-Nebušice, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 42656–42911', () => {
    expect(F01_TILES).toEqual([[-10, -7], [-11, -6], [-11, -7], [-12, -6]]);
    expect(F01_FIRST_SLOT).toBe(42656);
    expect(LOD1_MARGIN).toBe(64);
    expect(F01_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [0, 0], 1)])).toThrow(/nepatří oddílu pneb-01/);
  });

  it('ověřuje přesné listy IPR pro okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['-10/-7', ['28-9']], ['-11/-6', ['28-9', '29-9']],
      ['-11/-7', ['28-9', '29-9']], ['-12/-6', ['29-9']],
    ]);
    for (const tile of F01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([-10, -7])).toEqual([-5100, -3600, -4400, -2900]);
    expect(tileWindow([-12, -6])).toEqual([-6100, -3100, -5400, -2400]);
    expect(() => sheetsFor([-10, -6])).toThrow(/nepatří oddílu pneb-01/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí vstupů', () => {
    const assigned = assignSlots([
      entry('b', [-11, -6], 3), entry('c', [-10, -7], 2), entry('d', [-12, -6], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['c', 42656], ['b', 42657], ['d', 42658],
    ]);
  });

  it('počítá LOD0 a LOD1 samostatně pro každou dlaždici a drží rezervu 64 tris', () => {
    const result = selectAcrossTiles([
      entry('a', [-10, -7], 4, 1100, 400), entry('b', [-10, -7], 3, 400, 1100),
      entry('c', [-10, -7], 1, 600, 0), entry('d', [-11, -6], 2, 1900, 1900),
      entry('e', [-11, -6], 1, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'd']);
    expect(result.triangles.get('-10/-7')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-11/-6')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('e')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([42656, 42657, 42658]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu i 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [-10, -7], 1)], () => ({
      tiles: new Map([['t_-10_-7.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-10, -7], 1)], () => ({
      tiles: new Map([['t_-10_-7.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-10, -7], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, F01_TILES[i % F01_TILES.length], 200 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected.every(row => row.slot >= 42656 && row.slot <= 42783)).toBe(true);
    expect(full.selected.at(-1).slot).toBe(42783);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
