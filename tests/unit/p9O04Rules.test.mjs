import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, O04_FIRST_SLOT, O04_LAST_SLOT, O04_LIMITS, O04_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p9-o04-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('O04 · Praha 9, oddíl p9-04', () => {
  it('omezuje výběr na přidělené dlaždice a blok 44960–45215', () => {
    expect(O04_TILES).toEqual([[9, -9], [11, -6], [10, -8], [11, -7]]);
    expect(O04_FIRST_SLOT).toBe(44960);
    expect(O04_LAST_SLOT).toBe(45215);
    expect(O04_LIMITS).toEqual({ slots: 128, slotBlock: 256, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('1', [4, -9], 1)])).toThrow(/nepatří oddílu p9-04/);
  });

  it('přesně ověřuje listy IPR v okně včetně stometrového lemu', () => {
    const expected = new Map([
      ['9/-9', { bounds: [4400, -4600, 5100, -3900], sheets: ['24-9', '25-9'] }],
      ['11/-6', { bounds: [5400, -3100, 6100, -2400], sheets: ['54-0'] }],
      ['10/-8', { bounds: [4900, -4100, 5600, -3400], sheets: ['24-9', '25-9', '54-0', '55-0'] }],
      ['11/-7', { bounds: [5400, -3600, 6100, -2900], sheets: ['54-0'] }],
    ]);
    for (const tile of O04_TILES) {
      const label = tile.join('/'), { bounds, sheets } = expected.get(label);
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
      expect(() => buildingSheetSources({ tile, bounds, sheets: sheets.slice(1) }))
        .toThrow(sheets.length === 1 ? /Prázdný nebo duplicitní výběr/ : /chybí list IPR/);
    }
    expect(() => sheetsFor([9, -8])).toThrow(/nepatří oddílu p9-04/);
  });

  it('přiřazuje sloty souvisle od začátku bloku v pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('4', [11, -7], 1), entry('2', [11, -6], 1), entry('3', [10, -8], 1), entry('1', [9, -9], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['1', 44960], ['2', 44961], ['3', 44962], ['4', 44963],
    ]);
  });

  it('počítá LOD0 a LOD1 zvlášť a rezervuje 64 trojúhelníků pro odhad LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('1', [9, -9], 4, 1100, 400), entry('2', [9, -9], 3, 400, 1100),
      entry('3', [9, -9], 2, 600, 0), entry('4', [9, -9], 1, 0, 437),
      entry('5', [11, -6], 1, 0, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['1', '2', '5']);
    expect(result.triangles.get('9/-9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('11/-6')).toEqual({ lod0: 0, lod1: 1936, max: 1936 });
    expect(result.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([44960, 44961, 44962]);
  });

  it('hlídá BIN, fragmenty a 48 KiB oddílu; výběr nikdy nepřekročí 128 objektů', () => {
    const bin = selectAcrossTiles([entry('1', [9, -9], 1)], () => ({
      tiles: new Map([['t_9_-9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('1', [9, -9], 1)], () => ({
      tiles: new Map([['t_9_-9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('1')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('1', [9, -9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('1')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(String(i + 1), [9, -9], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(O04_FIRST_SLOT);
    expect(full.selected.at(-1).slot).toBe(O04_FIRST_SLOT + 127);
    expect(full.blocked.size).toBe(2);
  });
});
