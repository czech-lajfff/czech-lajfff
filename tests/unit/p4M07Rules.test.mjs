import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, footprintInSheetUnion, LOD1_MARGIN, M07_FIRST_SLOT, M07_LIMITS, M07_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m07-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M07 · Praha 4, čtyři dlaždice', () => {
  it('používá výhradně přidělené dlaždice a souvislý blok 39328–39583', () => {
    expect(M07_TILES).toEqual([[2, 9], [6, 7], [3, 9], [5, 8]]);
    expect(M07_FIRST_SLOT).toBe(39328);
    expect(LOD1_MARGIN).toBe(64);
    expect(M07_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [1, 9], 1)])).toThrow(/nepatří oddílu p4-07/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) =>
      entry(i, M07_TILES[i % M07_TILES.length], 1)))).toThrow(/blok 256 slotů/);
  });

  it('ověřuje přesné listy celého okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['2/9', ['56-3', '56-4', '57-3', '57-4']],
      ['6/7', ['55-3', '56-3']],
      ['3/9', ['56-3', '56-4']],
      ['5/8', ['56-3', '56-4']],
    ]);
    const windows = new Map([
      ['2/9', [900, 4400, 1600, 5100]],
      ['6/7', [2900, 3400, 3600, 4100]],
      ['3/9', [1400, 4400, 2100, 5100]],
      ['5/8', [2400, 3900, 3100, 4600]],
    ]);
    for (const tile of M07_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(tileWindow(tile)).toEqual(windows.get(label));
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([4, 9])).toThrow(/nepatří oddílu p4-07/);
  });

  it('ponechává půdorys mimo sjednocení obálek listů na náhradní geometrii', () => {
    const footprint = [0, 0, 100, 0, 100, 100, 0, 100];
    const projectBounds = box => box;
    expect(footprintInSheetUnion(footprint, [[-100, -100, 50, 200], [50, -100, 200, 200]], projectBounds)).toBe(true);
    expect(footprintInSheetUnion(footprint, [[-100, -100, 49, 200], [51, -100, 200, 200]], projectBounds)).toBe(false);
    expect(footprintInSheetUnion(footprint, [[0, 0, 200, 200]], projectBounds)).toBe(false);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const assigned = assignSlots([
      entry('last', [5, 8], 1), entry('second', [2, 9], 1), entry('third', [6, 7], 1),
      entry('first', [2, 9], 1), entry('fourth', [3, 9], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['second', 39328], ['first', 39329], ['third', 39330], ['fourth', 39331], ['last', 39332],
    ]);
  });

  it('počítá oba LOD samostatně s rezervou 64 a rozpočet nezaměňuje mezi dlaždicemi', () => {
    const result = selectAcrossTiles([
      entry('a', [2, 9], 4, 1100, 400), entry('b', [2, 9], 3, 400, 1100),
      entry('other-tile', [6, 7], 2.5, 1900, 1900),
      entry('over-lod0', [2, 9], 2, 600, 0), entry('over-lod1', [2, 9], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('2/9')).toEqual({ lod0: 1500, lod1: 1500, objects: 2, max: 1500 });
    expect(result.triangles.get('6/7')).toEqual({ lod0: 1900, lod1: 1900, objects: 1, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([39328, 39329, 39330]);
  });

  it('omezuje objekty na 128 na dlaždici a celkem na 256 slotů', () => {
    const oneTile = Array.from({ length: 129 }, (_, i) => entry(i, [2, 9], 130 - i));
    const limitedTile = selectAcrossTiles(oneTile, fits);
    expect(limitedTile.selected).toHaveLength(128);
    expect(limitedTile.selected.at(-1).slot).toBe(39455);
    expect(limitedTile.blocked.get(128)).toMatch(/limit 128 objektů dlaždice 2\/9/);

    const many = Array.from({ length: 257 }, (_, i) => entry(i, M07_TILES[i % 4], 257 - i));
    const limitedSection = selectAcrossTiles(many, fits);
    expect(limitedSection.selected).toHaveLength(256);
    expect(limitedSection.selected.at(-1).slot).toBe(39583);
    expect(limitedSection.blocked.size).toBe(1);
    expect([...limitedSection.blocked.values()]).toEqual(['limit 256 slotů oddílu']);
    expect(limitedSection.selected.every(row => row.slot >= 39328 && row.slot <= 39583)).toBe(true);
  });

  it('hlídá BIN, fragmenty a gzip celého oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [2, 9], 1)], () => ({
      tiles: new Map([['t_2_9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [2, 9], 1)], () => ({
      tiles: new Map([['t_2_9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [2, 9], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
