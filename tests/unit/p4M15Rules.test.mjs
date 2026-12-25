import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M15_FIRST_SLOT, M15_LIMITS, M15_MEASURE_REJECTIONS, M15_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m15-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M15 · Praha 4, dlaždice 9/8, 7/10 a 9/9', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 44704–44959', () => {
    expect(M15_TILES).toEqual([[9, 8], [7, 10], [9, 9]]);
    expect(M15_FIRST_SLOT).toBe(44704);
    expect(M15_LIMITS).toEqual({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [8, 8], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-15/);
  });

  it('přesně pokrývá okna dlaždic listy IPR včetně stometrového lemu', () => {
    const expected = new Map([
      ['9/8', { bounds: [4400, 3900, 5100, 4600], sheets: ['55-3', '55-4'] }],
      ['7/10', { bounds: [3400, 4900, 4100, 5600], sheets: ['55-4', '56-4'] }],
      ['9/9', { bounds: [4400, 4400, 5100, 5100], sheets: ['55-3', '55-4'] }],
    ]);
    for (const tile of M15_TILES) {
      const label = tile.join('/'), spec = expected.get(label), bounds = tileWindow(tile), sheets = sheetsFor(tile);
      expect(bounds).toEqual(spec.bounds);
      expect(sheets).toEqual(spec.sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(spec.sheets);
    }
    expect(() => sheetsFor([8, 8])).toThrow(/nepatří oddílu p4-15/);
  });

  it('přiděluje sloty souvisle v pořadí dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('a', [9, 9], 3), entry('b', [9, 8], 2), entry('c', [7, 10], 1),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([['b', 44704], ['c', 44705], ['a', 44706]]);
  });

  it('omezuje LOD0 a LOD1 zvlášť po dlaždicích a drží rezervu 64 tris pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [9, 8], 6, 1100, 400), entry('b', [7, 10], 5, 400, 1100),
      entry('c', [9, 8], 4, 1000, 200), entry('d', [7, 10], 3, 0, 900),
      entry('e', [9, 9], 2, 1900, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'e']);
    expect(result.triangles.get('9/8')).toEqual({ lod0: 1100, lod1: 400, max: 1100 });
    expect(result.triangles.get('7/10')).toEqual({ lod0: 400, lod1: 1100, max: 1100 });
    expect(result.triangles.get('9/9')).toEqual({ lod0: 1900, lod1: 1936, max: 1936 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('d')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('zaznamenává a odebírá střechy z konce pořadí po překročení měřené meze', () => {
    expect(M15_MEASURE_REJECTIONS.size).toBe(6);
    const removed = entry('measure', [7, 10], 1, 2, 1);
    removed.osmId = 61603610;
    const result = selectAcrossTiles([removed, entry('keep', [9, 8], 2)], fits);
    expect(result.selected.map(row => [row.key, row.slot])).toEqual([['keep', 44704]]);
    expect(result.blocked.get('measure')).toMatch(/ΔLOD1 \+2 052 > 2 000/);
  });

  it('hlídá BIN, fragmenty, oddíl a 128slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [9, 8], 1)], () => ({
      tiles: new Map([['t_9_8.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [7, 10], 1)], () => ({
      tiles: new Map([['t_7_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [9, 9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const perTile = Array.from({ length: 260 }, (_, i) => entry(i + 1, M15_TILES[i % 3], 260 - i));
    const full = selectAcrossTiles(perTile, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(44704);
    expect(full.selected.at(-1).slot).toBe(44959);
    expect(full.blocked.size).toBe(4);

    const tileCap = selectAcrossTiles(Array.from({ length: 130 }, (_, i) => entry(i + 1, [9, 8], 130 - i)), fits);
    expect(tileCap.selected).toHaveLength(128);
    expect(tileCap.blocked.size).toBe(2);
  });
});
