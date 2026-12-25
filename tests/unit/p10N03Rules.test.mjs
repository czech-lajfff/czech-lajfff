import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N03_FIRST_SLOT, N03_LIMITS, N03_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n03-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N03 · Praha 10, p10-03', () => {
  it('omezuje výběr na čtyři dlaždice a blok slotů 38048–38303', () => {
    expect(N03_TILES).toEqual([[7, 3], [5, 6], [6, 5], [7, 4]]);
    expect(N03_FIRST_SLOT).toBe(38048);
    expect(N03_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('9', [8, 3], 1)])).toThrow(/nepatří oddílu p10-03/);
    expect(() => sheetsFor([8, 3])).toThrow(/nepatří oddílu p10-03/);
  });

  it('přesně ověřuje listy každého okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['7/3', ['55-2']], ['5/6', ['56-3']],
      ['6/5', ['55-2', '55-3', '56-2', '56-3']], ['7/4', ['55-2', '55-3']],
    ]);
    for (const tile of N03_TILES) {
      const label = tile.join('/'), bounds = tileWindow(tile), sheets = sheetsFor(tile);
      expect(sheets).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(tileWindow([7, 3])).toEqual([3400, 1400, 4100, 2100]);
    expect(tileWindow([5, 6])).toEqual([2400, 2900, 3100, 3600]);
    expect(tileWindow([6, 5])).toEqual([2900, 2400, 3600, 3100]);
    expect(tileWindow([7, 4])).toEqual([3400, 1900, 4100, 2600]);
  });

  it('přiděluje sloty souvisle podle dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('1', [6, 5], 3), entry('2', [7, 3], 2), entry('3', [7, 4], 1),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([['2', 38048], ['1', 38049], ['3', 38050]]);
  });

  it('sdílí výběr napříč dlaždicemi a drží samostatnou rezervu LOD1 64', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('1', [7, 3], 4, 1100, 900), entry('2', [5, 6], 3, 900, 1100),
      entry('3', [7, 3], 2, 1000, 0), entry('4', [5, 6], 1, 0, 837),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['1', '2']);
    expect(result.triangles.get('7/3')).toEqual({ lod0: 1100, lod1: 900, max: 1100 });
    expect(result.triangles.get('5/6')).toEqual({ lod0: 900, lod1: 1100, max: 1100 });
    expect(result.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([38048, 38049]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu, 128 objektů na dlaždici a konec bloku', () => {
    const bin = selectAcrossTiles([entry('1', [7, 3], 1)], () => ({
      tiles: new Map([['t_7_3.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('1', [7, 3], 1)], () => ({
      tiles: new Map([['t_7_3.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('1')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('1', [7, 3], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('1')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(String(i + 1), [7, 3], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(38048);
    expect(full.selected.at(-1).slot).toBe(38175);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => reason === 'limit 128 objektů dlaždice 7/3')).toBe(true);

    const block = selectAcrossTiles([
      ...Array.from({ length: 128 }, (_, i) => entry(String(i + 1), [7, 3], 300 - i)),
      ...Array.from({ length: 129 }, (_, i) => entry(String(i + 129), [5, 6], 172 - i)),
    ], fits);
    expect(block.selected).toHaveLength(256);
    expect(block.selected[0].slot).toBe(38048);
    expect(block.selected.at(-1).slot).toBe(38303);
    expect(block.blocked.size).toBe(1);
    expect([...block.blocked.values()]).toEqual(['konec 256slotového bloku 38048–38303']);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(String(i), [7, 3], 1))))
      .toThrow(/Překročen 256slotový blok N03/);
  });
});
