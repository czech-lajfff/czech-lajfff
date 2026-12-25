import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, E01_FIRST_SLOT, E01_LIMITS, E01_TILES, LOD1_MARGIN,
  E01_MEASUREMENT_REMOVALS, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/plys-e01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('E01 · Praha-Lysolaje', () => {
  it('omezuje výběr na čtyři dlaždice a rezervovaný blok 40096–40351', () => {
    expect(E01_TILES).toEqual([[-6, -9], [-8, -8], [-7, -9], [-9, -8]]);
    expect(E01_FIRST_SLOT).toBe(40096);
    expect(E01_MEASUREMENT_REMOVALS).toEqual({ '-6/-9': [203094266, 506708388, 506708551, 506708556, 203092263] });
    expect(E01_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [4, -9], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu plys-01/);
    expect(() => sheetsFor([4, -9])).toThrow(/nepatří oddílu plys-01/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['-6/-9', ['27-9', '28-9']], ['-8/-8', ['28-9']],
      ['-7/-9', ['28-8', '28-9']], ['-9/-8', ['28-9']],
    ]);
    for (const tile of E01_TILES) {
      const key = tile.join('/'), bounds = tileWindow(tile), sheets = sheetsFor(tile);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(expected.get(key));
    }
    expect(tileWindow([-6, -9])).toEqual([-3100, -4600, -2400, -3900]);
  });

  it('přiděluje sloty souvisle podle pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('late', [-7, -9], 1), entry('first', [-6, -9], 2), entry('second', [-6, -9], 3),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['first', 40096], ['second', 40097], ['late', 40098],
    ]);
  });

  it('řadí společně přes oddíl, ale počítá LOD0 a LOD1 zvlášť po dlaždicích', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('first-lod0', [-6, -9], 5, 1100, 400),
      entry('first-lod1', [-6, -9], 4, 400, 1100),
      entry('second-tile', [-8, -8], 3, 1900, 1936),
      entry('over-lod0', [-6, -9], 2, 600, 0),
      entry('over-lod1', [-8, -8], 1, 0, 1),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['first-lod0', 'first-lod1', 'second-tile']);
    expect(result.triangles.get('-6/-9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-8/-8')).toEqual({ lod0: 1900, lod1: 1936, max: 1936 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([40096, 40097, 40098]);
  });

  it('hlídá BIN, fragmenty, oddíl a 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [-6, -9], 1)], () => ({
      tiles: new Map([['t_-6_-9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-6, -9], 1)], () => ({
      tiles: new Map([['t_-6_-9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-6, -9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, [-6, -9], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(40096);
    expect(full.selected.at(-1).slot).toBe(40223);
    expect(full.blocked.size).toBe(2);
  });
});
