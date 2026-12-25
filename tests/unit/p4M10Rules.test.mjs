import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M10_FIRST_SLOT, M10_LIMITS, M10_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m10-rules.mjs';

const entry = (key, tile, benefitPerCost = 1, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

const expectedSheets = new Map([
  ['5/9', ['56-3', '56-4']],
  ['3/10', ['56-4']],
  ['7/8', ['55-3', '55-4', '56-3', '56-4']],
  ['8/7', ['55-3']],
]);

describe('M10 · Praha 4, čtyři dlaždice p4-10', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 41120–41375', () => {
    expect(M10_TILES).toEqual([[5, 9], [3, 10], [7, 8], [8, 7]]);
    expect(M10_FIRST_SLOT).toBe(41120);
    expect(M10_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [4, 9])])).toThrow(/nepatří oddílu p4-10/);
    expect(() => selectAcrossTiles([entry('wrong', [4, 9])], fits)).toThrow(/nepatří oddílu p4-10/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    for (const tile of M10_TILES) {
      const label = tile.join('/');
      expect(sheetsFor(tile)).toEqual(expectedSheets.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expectedSheets.get(label));
    }
    expect(tileWindow([5, 9])).toEqual([2400, 4400, 3100, 5100]);
    expect(tileWindow([3, 10])).toEqual([1400, 4900, 2100, 5600]);
    expect(tileWindow([7, 8])).toEqual([3400, 3900, 4100, 4600]);
    expect(tileWindow([8, 7])).toEqual([3900, 3400, 4600, 4100]);
    expect(() => buildingSheetSources({ tile: [5, 9], bounds: tileWindow([5, 9]), sheets: ['56-3'] }))
      .toThrow();
    expect(() => sheetsFor([4, 9])).toThrow(/nepatří oddílu p4-10/);
  });

  it('přiděluje sloty souvisle podle pořadí dlaždic oddílu', () => {
    const slots = assignSlots([
      entry('8/7', [8, 7]), entry('7/8', [7, 8]), entry('3/10', [3, 10]), entry('5/9', [5, 9]),
    ]);
    expect(slots.map(row => [row.key, row.slot])).toEqual([
      ['5/9', 41120], ['3/10', 41121], ['7/8', 41122], ['8/7', 41123],
    ]);
  });

  it('počítá LOD0 a LOD1 zvlášť po dlaždicích a drží rezervu 64 tris pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a0', [5, 9], 4, 1100, 400), entry('a1', [5, 9], 3, 400, 1100),
      entry('over0', [5, 9], 2, 600, 0), entry('over1', [5, 9], 1, 0, 437),
      entry('other', [3, 10], 5, 1900, 1936),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a0', 'a1', 'other']);
    expect(result.triangles.get('5/9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('3/10')).toEqual({ lod0: 1900, lod1: 1936, max: 1936 });
    expect(result.blocked.get('over0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([41120, 41121, 41122]);
  });

  it('hlídá BIN, fragmenty, oddíl, 128 objektů na dlaždici a blok 256 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [5, 9])], () => ({
      tiles: new Map([['t_5_9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [5, 9])], () => ({
      tiles: new Map([['t_5_9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [5, 9])], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const tileFull = selectAcrossTiles(Array.from({ length: 130 }, (_, i) =>
      entry(i + 1, [5, 9], 130 - i)), fits);
    expect(tileFull.selected).toHaveLength(128);
    expect(tileFull.selected[0].slot).toBe(41120);
    expect(tileFull.selected.at(-1).slot).toBe(41247);
    expect(tileFull.blocked.size).toBe(2);
    expect([...tileFull.blocked.values()].every(reason => /limit 128 objektů dlaždice 5\/9/.test(reason))).toBe(true);

    const many = Array.from({ length: 300 }, (_, i) => entry(i + 1, M10_TILES[i % M10_TILES.length], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(41120);
    expect(full.selected.at(-1).slot).toBe(41375);
    expect(full.blocked.size).toBe(44);
    expect([...full.selected].map(row => row.slot)).toEqual(Array.from({ length: 256 }, (_, i) => 41120 + i));
  });
});
