import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, H01_FIRST_SLOT, H01_LIMITS, H01_TILES, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/ptroja-h01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('H01 · Praha-Troja, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a blok 36512–36767', () => {
    expect(H01_TILES).toEqual([[-1, -7], [0, -7], [-2, -7], [-3, -7]]);
    expect(H01_FIRST_SLOT).toBe(36512);
    expect(H01_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(LOD1_MARGIN).toBe(64);
    expect(() => assignSlots([entry('wrong', [1, -7], 1)])).toThrow(/nepatří oddílu ptroja-01/);
  });

  it('ověřuje přesně listy IPR pokrývající okno včetně lemu 100 m', () => {
    const expected = new Map([
      ['-1/-7', ['26-9', '27-9', '56-0', '57-0']],
      ['0/-7', ['26-9', '27-9', '56-0', '57-0']],
      ['-2/-7', ['27-9', '57-0']],
      ['-3/-7', ['27-9', '57-0']],
    ]);
    expect(tileWindow([-1, -7])).toEqual([-600, -3600, 100, -2900]);
    for (const tile of H01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([1, -7])).toThrow(/nepatří oddílu ptroja-01/);
  });

  it('přiřazuje sloty souvisle od počátku a řadí je podle dlaždic oddílu', () => {
    const result = assignSlots([
      entry('west2', [-2, -7], 1), entry('west1', [-1, -7], 3), entry('east', [0, -7], 2),
    ]);
    expect(result.map(row => [row.key, row.slot])).toEqual([
      ['west1', 36512], ['east', 36513], ['west2', 36514],
    ]);
  });

  it('počítá LOD0 a LOD1 nezávisle po dlaždicích a drží rezervu 64 tris pro LOD1', () => {
    const result = selectAcrossTiles([
      entry('a', [-1, -7], 4, 1100, 400), entry('b', [-1, -7], 3, 400, 1100),
      entry('c', [-1, -7], 1, 600, 0), entry('d', [0, -7], 2, 1900, 1900),
      entry('e', [0, -7], 1, 0, 100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'd']);
    expect(result.triangles.get('-1/-7')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('0/-7')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('e')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([36512, 36513, 36514]);
  });

  it('hlídá BIN, fragmenty, oddíl, 128 objektů na dlaždici a celý blok slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [-1, -7], 1)], () => ({
      tiles: new Map([['t_-1_-7.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('frag', [-1, -7], 1)], () => ({
      tiles: new Map([['t_-1_-7.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('frag')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-1, -7], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const manyOneTile = Array.from({ length: 130 }, (_, i) => entry(`tile-${i}`, [-1, -7], 130 - i));
    const tileFull = selectAcrossTiles(manyOneTile, fits);
    expect(tileFull.selected).toHaveLength(128);
    expect([...tileFull.blocked.values()].every(reason => /128 objektů dlaždice/.test(reason))).toBe(true);

    const many = Array.from({ length: 300 }, (_, i) => entry(i, H01_TILES[i % H01_TILES.length], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(36512);
    expect(full.selected.at(-1).slot).toBe(36767);
    expect(full.selected.every(row => row.slot >= 36512 && row.slot <= 36767)).toBe(true);
    expect(full.blocked.size).toBe(44);
    expect([...full.blocked.values()].every(reason => /konec bloku 36512–36767/.test(reason))).toBe(true);
  });
});
