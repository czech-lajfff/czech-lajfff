import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, footprintWithinSheets, LOD1_MARGIN, P18_I01_FIRST_SLOT, P18_I01_LIMITS, P18_I01_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p18-i01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('I01 · Praha 18, dvě dlaždice', () => {
  it('používá jen přidělené dlaždice a souvislý blok slotů 47008–47263', () => {
    expect(P18_I01_TILES).toEqual([[11, -10], [11, -11]]);
    expect(P18_I01_FIRST_SLOT).toBe(47008);
    expect(P18_I01_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [11, -9], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p18-01/);
  });

  it('přesně ověřuje listy IPR pro celé okno včetně 100m lemu', () => {
    const expected = new Map([
      ['11/-10', [5400, -5100, 6100, -4400]],
      ['11/-11', [5400, -5600, 6100, -4900]],
    ]);
    for (const tile of P18_I01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(tileWindow(tile)).toEqual(expected.get(label));
      expect(sheetsFor(tile)).toEqual(['24-9']);
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(['24-9']);
    }
    expect(() => sheetsFor([10, -10])).toThrow(/nepatří oddílu p18-01/);
  });

  it('ponechá náhradní geometrii, pokud půdorys se 100m lemem přesáhne obálku listů', () => {
    expect(footprintWithinSheets([5750, -4750, 5760, -4750, 5760, -4740, 5750, -4740], ['24-9'])).toBe(true);
    expect(footprintWithinSheets([0, 0, 10, 0, 10, 10, 0, 10], ['24-9'])).toBe(false);
  });

  it('přiřazuje sloty souvisle od začátku bloku podle pořadí dlaždic', () => {
    const selected = assignSlots([
      entry('b', [11, -11], 3), entry('a', [11, -10], 2), entry('c', [11, -11], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['a', 47008], ['b', 47009], ['c', 47010],
    ]);
  });

  it('hlídá LOD0 a LOD1 odděleně a drží rezervu 64 trojúhelníků pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0', [11, -10], 4, 1100, 400),
      entry('lod1', [11, -10], 3, 400, 1100),
      entry('over-lod0', [11, -10], 2, 600, 0),
      entry('over-lod1', [11, -10], 1, 0, 437),
      entry('other-tile', [11, -11], 2.5, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('11/-10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('11/-11')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([47008, 47009, 47010]);
  });

  it('hlídá BIN, fragmenty a velikost oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [11, -10], 1)], () => ({
      tiles: new Map([['t_11_-10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [11, -10], 1)], () => ({
      tiles: new Map([['t_11_-10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [11, -10], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });

  it('nepřekročí 128 objektů a zachová souvislé sloty', () => {
    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, P18_I01_TILES[i % 2], 130 - i));
    const result = selectAcrossTiles(many, fits);
    expect(result.selected).toHaveLength(128);
    expect(result.selected[0].slot).toBe(47008);
    expect(result.selected.at(-1).slot).toBe(47135);
    expect(result.blocked.size).toBe(2);
    expect([...result.blocked.values()].every(reason => /128 slotů/.test(reason))).toBe(true);
  });
});
