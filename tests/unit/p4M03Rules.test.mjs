import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M03_FIRST_SLOT, M03_LIMITS, M03_TILES, SLOT_BLOCK_SIZE,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m03-rules.mjs';

const entry = (key, benefitPerCost, tile = [0, 7], lod0Triangles = 0, lod1Triangles = 0) => ({
  key, osmId: Number(key) || 1, tile, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M03 · Praha 4, oddíl p4-03', () => {
  it('omezuje výběr na čtyři přidělené dlaždice a souvislý blok od 37280', () => {
    expect(M03_TILES).toEqual([[0, 7], [1, 7], [2, 7], [4, 6]]);
    expect(M03_FIRST_SLOT).toBe(37280);
    expect(SLOT_BLOCK_SIZE).toBe(256);
    expect(M03_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', 1, [3, 7])])).toThrow(/nepatří oddílu p4-03/);
  });

  it('přesně ověřuje listy pro okna včetně stometrového lemu', () => {
    const expected = [
      [[0, 7], [-100, 3400, 600, 4100], ['57-3']],
      [[1, 7], [400, 3400, 1100, 4100], ['56-3', '57-3']],
      [[2, 7], [900, 3400, 1600, 4100], ['56-3', '57-3']],
      [[4, 6], [1900, 2900, 2600, 3600], ['56-3']],
    ];
    for (const [tile, bounds, sheets] of expected) {
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([3, 7])).toThrow(/nepatří oddílu p4-03/);
    expect(() => buildingSheetSources({ tile: [0, 7], bounds: tileWindow([0, 7]), sheets: ['56-3', '57-3'] }))
      .toThrow(/mimo okno včetně lemu/);
  });

  it('přiděluje souvislé sloty v pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('later', 5, [4, 6]), entry('middle', 4, [1, 7]),
      entry('first-b', 3, [0, 7]), entry('first-a', 2, [0, 7]),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['first-b', 37280], ['first-a', 37281], ['middle', 37282], ['later', 37283],
    ]);
  });

  it('počítá LOD0 a LOD1 zvlášť a drží rezervu LOD1 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0', 4, [0, 7], 1200, 900),
      entry('lod1', 3, [0, 7], 400, 1036),
      entry('other-tile', 2, [1, 7], 1999, 1936),
      entry('over-lod0', 1, [0, 7], 600, 0),
      entry('over-lod1', .5, [0, 7], 0, 1),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('0/7')).toEqual({ lod0: 1600, lod1: 1936, max: 1936 });
    expect(result.triangles.get('1/7')).toEqual({ lod0: 1999, lod1: 1936, max: 1999 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2200/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([37280, 37281, 37282]);
  });

  it('hlídá BIN, fragmenty, gzip oddílu, 128 objektů dlaždice a 256 slotů bloku', () => {
    const bin = selectAcrossTiles([entry('bin', 1)], () => ({
      tiles: new Map([['t_0_7.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', 1)], () => ({
      tiles: new Map([['t_0_7.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const perTile = Array.from({ length: 129 }, (_, i) => entry(String(i + 1), 130 - i));
    const cappedTile = selectAcrossTiles(perTile, fits);
    expect(cappedTile.selected).toHaveLength(128);
    expect(cappedTile.selected.at(-1).slot).toBe(37407);
    expect(cappedTile.blocked.get('129')).toMatch(/limit 128 objektů dlaždice 0\/7/);

    const many = Array.from({ length: 258 }, (_, i) => entry(String(i + 1), 260 - i,
      M03_TILES[i % M03_TILES.length]));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(37280);
    expect(full.selected.at(-1).slot).toBe(37535);
    expect(full.blocked.size).toBe(2);
  });
});
