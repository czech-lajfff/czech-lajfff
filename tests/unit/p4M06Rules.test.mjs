import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M06_FIRST_SLOT, M06_LIMITS, M06_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m06-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M06 · Praha 4, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 38816–39071', () => {
    expect(M06_TILES).toEqual([[-1, 9], [0, 9], [1, 9], [4, 8]]);
    expect(M06_FIRST_SLOT).toBe(38816);
    expect(LOD1_MARGIN).toBe(64);
    expect(M06_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [2, 9], 1)])).toThrow(/nepatří oddílu p4-06/);
  });

  it('ověřuje přesný úplný výběr listů pro okno včetně lemu 100 m', () => {
    const expected = new Map([
      ['-1/9', ['57-3', '57-4']], ['0/9', ['57-3', '57-4']],
      ['1/9', ['56-3', '56-4', '57-3', '57-4']], ['4/8', ['56-3']],
    ]);
    expect(tileWindow([-1, 9])).toEqual([-600, 4400, 100, 5100]);
    for (const tile of M06_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([3, 9])).toThrow(/nepatří oddílu p4-06/);
  });

  it('řadí sloty souvisle od 38816 podle dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('c', [1, 9], 3), entry('b', [0, 9], 2), entry('d', [4, 8], 1), entry('a', [-1, 9], 4),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['a', 38816], ['b', 38817], ['c', 38818], ['d', 38819],
    ]);
  });

  it('počítá LOD0 a LOD1 odděleně a drží rezervu 64 tris na každé dlaždici', () => {
    const result = selectAcrossTiles([
      entry('lod0', [-1, 9], 4, 1100, 400), entry('lod1', [-1, 9], 3, 400, 1100),
      entry('other-tile', [0, 9], 2, 1900, 1900), entry('over-lod0', [-1, 9], 1, 600, 0),
      entry('over-lod1', [-1, 9], 0.5, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('-1/9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('0/9')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([38816, 38817, 38818]);
  });

  it('hlídá BIN, fragmenty, oddíl, 128 objektů na dlaždici a 256 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [-1, 9], 1)], () => ({
      tiles: new Map([['t_-1_9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-1, 9], 1)], () => ({
      tiles: new Map([['t_-1_9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-1, 9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const perTile = Array.from({ length: 130 }, (_, i) => entry(`tile-${i}`, [-1, 9], 130 - i));
    const capped = selectAcrossTiles(perTile, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.size).toBe(2);
    expect([...capped.blocked.values()].every(reason => /128 objektů dlaždice/.test(reason))).toBe(true);

    const many = Array.from({ length: 260 }, (_, i) => entry(i + 1, M06_TILES[i % 4], 260 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(38816);
    expect(full.selected.at(-1).slot).toBe(39071);
    expect(full.blocked.size).toBe(4);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
