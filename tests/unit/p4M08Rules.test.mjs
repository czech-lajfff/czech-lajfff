import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M08_FIRST_SLOT, M08_LIMITS, M08_TILES, selectAcrossTiles,
  sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m08-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M08 · Praha 4, oddíl p4-08', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 40352–40607', () => {
    expect(M08_TILES).toEqual([[-1, 10], [0, 10], [4, 9], [-2, 10]]);
    expect(M08_FIRST_SLOT).toBe(40352);
    expect(M08_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('1', [1, 10], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-08/);
    expect(() => selectAcrossTiles([wrong], fits)).toThrow(/nepatří oddílu p4-08/);
  });

  it('přesně ověřuje listy IPR všech oken včetně stometrového lemu', () => {
    const expected = new Map([
      ['-1/10', { window: [-600, 4900, 100, 5600], sheets: ['57-3', '57-4'] }],
      ['0/10', { window: [-100, 4900, 600, 5600], sheets: ['57-3', '57-4'] }],
      ['4/9', { window: [1900, 4400, 2600, 5100], sheets: ['56-3', '56-4'] }],
      ['-2/10', { window: [-1100, 4900, -400, 5600], sheets: ['57-3', '57-4'] }],
    ]);
    for (const tile of M08_TILES) {
      const label = tile.join('/'), { window, sheets } = expected.get(label);
      expect(tileWindow(tile)).toEqual(window);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds: window, sheets }).map(source => source.sheet)).toEqual(sheets);
      expect(() => buildingSheetSources({ tile, bounds: window, sheets: sheets.slice(1) })).toThrow();
      expect(() => buildingSheetSources({ tile, bounds: window, sheets: [...sheets, '56-2'] })).toThrow();
    }
    expect(() => sheetsFor([4, 10])).toThrow(/nepatří oddílu p4-08/);
  });

  it('řadí sloty souvisle od začátku bloku podle pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('4', [-2, 10], 4), entry('2', [0, 10], 2), entry('1', [-1, 10], 1), entry('3', [4, 9], 3),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['1', 40352], ['2', 40353], ['3', 40354], ['4', 40355],
    ]);
  });

  it('hlídá ΔLOD0 a ΔLOD1 zvlášť po dlaždicích a drží rezervu 64 tris pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const selected = selectAcrossTiles([
      entry('1', [-1, 10], 5, 1100, 400), entry('2', [0, 10], 4, 400, 1100),
      entry('3', [-1, 10], 3, 1000, 0), entry('4', [-2, 10], 2, 0, 1936),
      entry('5', [-2, 10], 1, 0, 1),
    ], fits);
    expect(selected.selected.map(row => row.key)).toEqual(['1', '2', '4']);
    expect(selected.triangles.get('-1/10')).toEqual({ lod0: 1100, lod1: 400, max: 1100 });
    expect(selected.triangles.get('0/10')).toEqual({ lod0: 400, lod1: 1100, max: 1100 });
    expect(selected.triangles.get('-2/10')).toEqual({ lod0: 0, lod1: 1936, max: 1936 });
    expect(selected.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(selected.blocked.get('5')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(selected.selected.map(row => row.slot)).toEqual([40352, 40353, 40354]);
  });

  it('hlídá BIN, fragmenty, oddíl a 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('1', [-1, 10], 1)], () => ({
      tiles: new Map([['t_-1_10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('1', [-1, 10], 1)], () => ({
      tiles: new Map([['t_-1_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('1')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('1', [-1, 10], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('1')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(String(i + 1), M08_TILES[i % M08_TILES.length], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(40352);
    expect(full.selected.at(-1).slot).toBe(40479);
    expect(full.blocked.size).toBe(2);
  });
});
