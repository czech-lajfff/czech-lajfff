import { describe, expect, it } from 'vitest';
import { buildingSheetExtent, buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import {
  assignSlots, LOD1_MARGIN, N04_FIRST_SLOT, N04_LIMITS, N04_TILES, selectAcrossTiles,
  sheetBoundsCover, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n04-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number.isFinite(Number(key)) ? Number(key) : benefitPerCost,
  benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N04 · Praha 10, oddíl p10-04', () => {
  it('omezuje dlaždice a souvislý blok slotů 38560–38815', () => {
    expect(N04_TILES).toEqual([[6, 6], [8, 3], [7, 5], [8, 4]]);
    expect(N04_FIRST_SLOT).toBe(38560);
    expect(LOD1_MARGIN).toBe(64);
    expect(N04_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('x', [9, 4], 1)])).toThrow(/nepatří oddílu p10-04/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(i, [6, 6], 1))))
      .toThrow(/přesáhl blok 256 slotů/);
  });

  it('vyžaduje přesné listy okna včetně 100m lemu a plné pokrytí okna', () => {
    const expected = new Map([
      ['6/6', ['55-3', '56-3']], ['8/3', ['55-2']],
      ['7/5', ['55-2', '55-3']], ['8/4', ['55-2', '55-3']],
    ]);
    for (const tile of N04_TILES) {
      const label = `${tile[0]}/${tile[1]}`, sheets = expected.get(label), bounds = tileWindow(tile);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
      expect(sheetBoundsCover(krovakBounds(bounds), sheets.map(buildingSheetExtent))).toBe(true);
    }
    expect(tileWindow([6, 6])).toEqual([2900, 2900, 3600, 3600]);
    expect(tileWindow([8, 3])).toEqual([3900, 1400, 4600, 2100]);
    expect(() => buildingSheetSources({ tile: [8, 4], bounds: tileWindow([8, 4]), sheets: ['55-2'] }))
      .toThrow(/chybí list IPR 55-3/);
    expect(() => sheetsFor([6, 5])).toThrow(/nepatří oddílu p10-04/);
  });

  it('ověřuje celé lemované půdorysy proti sjednocení obálek listů', () => {
    expect(sheetBoundsCover([0, 0, 10, 10], [[0, 0, 6, 10], [6, 0, 10, 10]])).toBe(true);
    expect(sheetBoundsCover([0, 0, 10, 10], [[0, 0, 4, 10], [5, 0, 10, 10]])).toBe(false);
    expect(sheetBoundsCover([0, 0, 10, 10], [[0, 0, 10, 4], [0, 6, 10, 10]])).toBe(false);
  });

  it('přiřazuje souvislé sloty podle pořadí dlaždic a uvnitř pořadí výběru', () => {
    const assigned = assignSlots([
      entry('8', [8, 3], 4), entry('6b', [6, 6], 2), entry('7', [7, 5], 1), entry('6a', [6, 6], 3),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['6b', 38560], ['6a', 38561], ['8', 38562], ['7', 38563],
    ]);
  });

  it('počítá LOD0 a LOD1 samostatně po dlaždicích a drží rezervu LOD1 64', () => {
    const result = selectAcrossTiles([
      entry('a', [6, 6], 5, 1200, 500), entry('b', [6, 6], 4, 400, 1000),
      entry('c', [6, 6], 3, 500, 0), entry('d', [6, 6], 2, 0, 437),
      entry('e', [8, 3], 1, 1800, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'e']);
    expect(result.triangles.get('6/6')).toEqual({ lod0: 1600, lod1: 1500, max: 1600 });
    expect(result.triangles.get('8/3')).toEqual({ lod0: 1800, lod1: 1936, max: 1936 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('d')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([38560, 38561, 38562]);
  });

  it('hlídá BIN, fragmenty, 48 KiB oddílu, 128 objektů na dlaždici a celý blok', () => {
    const bin = selectAcrossTiles([entry('bin', [6, 6], 1)], () => ({
      tiles: new Map([['t_6_6.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [6, 6], 1)], () => ({
      tiles: new Map([['t_6_6.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [6, 6], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const perTile = selectAcrossTiles(Array.from({ length: 130 }, (_, i) => entry(i + 1, [6, 6], 130 - i)), fits);
    expect(perTile.selected).toHaveLength(128);
    expect([...perTile.blocked.values()].every(reason => /128 objektů dlaždice 6\/6/.test(reason))).toBe(true);

    const many = N04_TILES.flatMap((tile, ti) => Array.from({ length: ti === 3 ? 65 : 64 }, (_, i) =>
      entry(`${ti}-${i}`, tile, 257 - (ti * 65 + i))));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(38560);
    expect(full.selected.at(-1).slot).toBe(38815);
    expect(full.blocked.size).toBe(1);
    expect([...full.blocked.values()]).toEqual(['limit 256 slotů oddílu']);
  });
});
