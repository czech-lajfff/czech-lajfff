import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, O02_FIRST_SLOT, O02_LIMITS, O02_SLOT_COUNT, O02_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p9-o02-rules.mjs';

let nextId = 1;
const entry = (tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => {
  const id = nextId++;
  return { key: `candidate-${id}`, osmId: id, tile, benefitPerCost, areaM2: benefitPerCost,
    lod0Triangles, lod1Triangles };
};
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('O02 · Praha 9, oddíl p9-02', () => {
  it('omezuje výběr na čtyři přidělené dlaždice a blok 42144–42399', () => {
    expect(O02_TILES).toEqual([[10, -5], [11, -2], [11, -3], [10, -6]]);
    expect(O02_FIRST_SLOT).toBe(42144);
    expect(O02_SLOT_COUNT).toBe(256);
    expect(O02_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry([9, -5], 1)])).toThrow(/nepatří oddílu p9-02/);
    expect(() => assignSlots(Array.from({ length: 257 }, () => entry([10, -5], 1))))
      .toThrow(/Blok slotů 42144–42399 nestačí/);
  });

  it('ověřuje přesně všechny listy oken se stometrovým lemem', () => {
    const expected = new Map([
      ['10/-5', [[4900, -2600, 5600, -1900], ['54-0', '55-0']]],
      ['11/-2', [[5400, -1100, 6100, -400], ['54-1']]],
      ['11/-3', [[5400, -1600, 6100, -900], ['54-1']]],
      ['10/-6', [[4900, -3100, 5600, -2400], ['54-0', '55-0']]],
    ]);
    for (const tile of O02_TILES) {
      const label = tile.join('/'), [bounds, sheets] = expected.get(label);
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([10, -4])).toThrow(/nepatří oddílu p9-02/);
  });

  it('přiřazuje sloty souvisle v pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry([10, -6], 4), entry([11, -2], 3), entry([10, -5], 2), entry([11, -3], 1),
    ]);
    expect(assigned.map(row => [row.tile.join('/'), row.slot])).toEqual([
      ['10/-5', 42144], ['11/-2', 42145], ['11/-3', 42146], ['10/-6', 42147],
    ]);
  });

  it('řadí společně podle přínosu/ceny a drží odhad LOD1 pod 1 936 tris na dlaždici', () => {
    expect(LOD1_MARGIN).toBe(64);
    const candidates = [
      entry([10, -5], 4, 1100, 400),
      entry([11, -2], 3, 400, 1100),
      entry([10, -5], 2, 901, 0),
      entry([11, -2], 1, 0, 837),
    ];
    const result = selectAcrossTiles(candidates, fits);
    expect(result.selected.map(row => row.key)).toEqual(candidates.slice(0, 2).map(row => row.key));
    expect(result.triangles.get('10/-5')).toEqual({ lod0: 1100, lod1: 400, max: 1100 });
    expect(result.triangles.get('11/-2')).toEqual({ lod0: 400, lod1: 1100, max: 1100 });
    expect(result.blocked.get(candidates[2].key)).toMatch(/ΔLOD0 2001/);
    expect(result.blocked.get(candidates[3].key)).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([42144, 42145]);
  });

  it('hlídá limity po dlaždicích, součet oddílu, BIN, fragmenty a blok slotů', () => {
    const bin = selectAcrossTiles([entry([10, -5], 1)], () => ({
      tiles: new Map([['t_10_-5.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.values().next().value).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry([10, -5], 1)], () => ({
      tiles: new Map([['t_10_-5.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.values().next().value).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry([10, -5], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.values().next().value).toMatch(/limit oddílu 48 KiB/);

    const tooManyOnTile = Array.from({ length: 129 }, (_, i) => entry([10, -5], 129 - i));
    const tileLimited = selectAcrossTiles(tooManyOnTile, fits);
    expect(tileLimited.selected).toHaveLength(128);
    expect([...tileLimited.blocked.values()]).toContain('limit 128 objektů dlaždice 10/-5');

    const spread = Array.from({ length: 257 }, (_, i) => entry(O02_TILES[i % O02_TILES.length], 257 - i));
    const blockLimited = selectAcrossTiles(spread, fits);
    expect(blockLimited.selected).toHaveLength(256);
    expect(blockLimited.selected[0].slot).toBe(42144);
    expect(blockLimited.selected.at(-1).slot).toBe(42399);
    expect(blockLimited.blocked.size).toBe(1);
    expect(blockLimited.blocked.values().next().value).toBe('limit 256 slotů oddílu');
  });
});
