import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N07_FIRST_SLOT, N07_LIMITS, N07_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n07-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key) || key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N07 · Praha 10, p10-07', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý 256slotový blok', () => {
    expect(N07_TILES).toEqual([[8, 6], [10, 2], [9, 5], [10, 3]]);
    expect(N07_FIRST_SLOT).toBe(40864);
    expect(N07_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragmentsPerTile: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [8, 5], 1)])).toThrow(/nepatří oddílu p10-07/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(i, [8, 6], 1))))
      .toThrow(/Blok slotů/);
  });

  it('přesně ověřuje listy IPR v okně každé dlaždice včetně 100m lemu', () => {
    const expected = new Map([
      ['8/6', ['55-3']], ['10/2', ['54-2', '55-2']],
      ['9/5', ['55-2', '55-3']], ['10/3', ['54-2', '55-2']],
    ]);
    for (const tile of N07_TILES) {
      const label = tile.join('/'), bounds = tileWindow(tile), sheets = sheetsFor(tile);
      expect(sheets).toEqual(expected.get(label));
      expect(bounds).toEqual([tile[0] * 500 - 100, tile[1] * 500 - 100,
        tile[0] * 500 + 600, tile[1] * 500 + 600]);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => buildingSheetSources({ tile: [8, 6], bounds: tileWindow([8, 6]), sheets: ['55-2'] }))
      .toThrow(/chybí list IPR|mimo okno/);
    expect(() => sheetsFor([8, 5])).toThrow(/nepatří oddílu p10-07/);
  });

  it('přiděluje sloty souvisle od 40864 v pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('a', [10, 3], 3), entry('b', [8, 6], 4), entry('c', [8, 6], 2), entry('d', [10, 2], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['b', 40864], ['c', 40865], ['d', 40866], ['a', 40867],
    ]);
  });

  it('uplatňuje oddělené limity LOD0/LOD1, rezervu LOD1 64 a limity po dlaždicích', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [8, 6], 8, 1100, 400), entry('b', [8, 6], 7, 400, 1100),
      entry('c', [8, 6], 6, 600, 0), entry('d', [8, 6], 5, 0, 437),
      entry('e', [10, 2], 4, 1500, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'e']);
    expect(result.triangles.get('8/6')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('10/2')).toEqual({ lod0: 1500, lod1: 1900, max: 1900 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('d')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([40864, 40865, 40866]);
  });

  it('hlídá počet objektů na dlaždici, fragmenty, BIN a 48KiB oddílu', () => {
    const objects = Array.from({ length: 129 }, (_, i) => entry(`a${i}`, [8, 6], 200 - i));
    const capped = selectAcrossTiles(objects, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.get('a128')).toMatch(/128 objektů/);

    const fragment = selectAcrossTiles([entry('fragment', [8, 6], 1)], () => ({
      tiles: new Map([['t_8_6.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 10,
    }));
    expect(fragment.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);
    const bin = selectAcrossTiles([entry('bin', [8, 6], 1)], () => ({
      tiles: new Map([['t_8_6.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 10,
    }));
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);
    const part = selectAcrossTiles([entry('part', [8, 6], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.blocked.get('part')).toMatch(/oddílu 48 KiB/);
  });
});
