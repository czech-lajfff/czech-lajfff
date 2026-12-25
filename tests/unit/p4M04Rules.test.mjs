import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M04_FIRST_SLOT, M04_LIMITS, M04_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m04-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M04 · Praha 4, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a blok 37792–38047', () => {
    expect(M04_TILES).toEqual([[3, 7], [-1, 8], [0, 8], [1, 8]]);
    expect(M04_FIRST_SLOT).toBe(37792);
    expect(LOD1_MARGIN).toBe(64);
    expect(M04_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [2, 8], 1)])).toThrow(/nepatří oddílu p4-04/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['3/7', ['56-3']], ['-1/8', ['57-3']], ['0/8', ['57-3']], ['1/8', ['56-3', '57-3']],
    ]);
    expect(tileWindow([3, 7])).toEqual([1400, 3400, 2100, 4100]);
    for (const tile of M04_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([2, 8])).toThrow(/nepatří oddílu p4-04/);
  });

  it('přiděluje sloty souvisle podle pořadí dlaždic oddílu', () => {
    expect(assignSlots([
      entry('b', [-1, 8], 3), entry('c', [3, 7], 2), entry('d', [1, 8], 1),
    ]).map(row => [row.key, row.slot])).toEqual([
      ['c', 37792], ['b', 37793], ['d', 37794],
    ]);
  });

  it('hlídá ΔLOD0 a ΔLOD1 zvlášť, s rezervou 64 pro LOD1 a sdíleným výběrem', () => {
    const result = selectAcrossTiles([
      entry('lod0', [3, 7], 5, 1100, 400), entry('lod1', [3, 7], 4, 400, 1100),
      entry('other-tile', [-1, 8], 3, 2000, 1936), entry('over-lod0', [3, 7], 2, 600, 0),
      entry('over-lod1', [3, 7], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('3/7')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-1/8')).toEqual({ lod0: 2000, lod1: 1936, max: 2000 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([37792, 37793, 37794]);
  });

  it('omezuje BIN, úlomky, oddíl a souvislý 256slotový blok', () => {
    const bin = selectAcrossTiles([entry('bin', [3, 7], 1)], () => ({
      tiles: new Map([['t_3_7.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [3, 7], 1)], () => ({
      tiles: new Map([['t_3_7.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [3, 7], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 258 }, (_, i) => entry(i + 1, M04_TILES[i % 4], 258 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(37792);
    expect(full.selected.at(-1).slot).toBe(38047);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);

    const overTile = selectAcrossTiles(Array.from({ length: 129 }, (_, i) => entry(i + 1, [3, 7], 129 - i)), fits);
    expect(overTile.selected).toHaveLength(128);
    expect(overTile.selected.at(-1).slot).toBe(37919);
    expect(overTile.blocked.get(129)).toMatch(/128 objektů dlaždice 3\/7/);
  });
});
