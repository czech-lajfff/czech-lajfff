import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, M09_FIRST_SLOT, M09_LIMITS, M09_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m09-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M09 · Praha 4, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a blok 40608–40863', () => {
    expect(M09_TILES).toEqual([[1, 10], [7, 7], [6, 8], [2, 10]]);
    expect(M09_FIRST_SLOT).toBe(40608);
    expect(LOD1_MARGIN).toBe(64);
    expect(M09_LIMITS).toEqual({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [2, 9], 1)])).toThrow(/nepatří oddílu p4-09/);
  });

  it('ověřuje přesné listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['1/10', ['56-3', '56-4', '57-3', '57-4']],
      ['7/7', ['55-3', '56-3']],
      ['6/8', ['55-3', '55-4', '56-3', '56-4']],
      ['2/10', ['56-3', '56-4', '57-3', '57-4']],
    ]);
    for (const tile of M09_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([1, 10])).toEqual([400, 4900, 1100, 5600]);
    expect(tileWindow([6, 8])).toEqual([2900, 3900, 3600, 4600]);
    expect(() => sheetsFor([3, 10])).toThrow(/nepatří oddílu p4-09/);
  });

  it('přiděluje sloty souvisle podle dlaždic oddílu', () => {
    const selected = assignSlots([
      entry('b', [7, 7], 3), entry('c', [1, 10], 2), entry('d', [2, 10], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['c', 40608], ['b', 40609], ['d', 40610],
    ]);
  });

  it('počítá každý stav odděleně a drží rezervu 64 tris pro LOD1', () => {
    const result = selectAcrossTiles([
      entry('lod0', [1, 10], 4, 1100, 400), entry('lod1', [1, 10], 3, 400, 1100),
      entry('over-lod0', [1, 10], 2, 600, 0), entry('over-lod1', [1, 10], 1, 0, 437),
      entry('other-tile', [7, 7], 0.5, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('1/10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('7/7')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('hlídá BIN, fragmenty, 128 objektů na dlaždici a blok 256 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [1, 10], 1)], () => ({
      tiles: new Map([['t_1_10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [1, 10], 1)], () => ({
      tiles: new Map([['t_1_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [1, 10], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const tileFull = selectAcrossTiles(Array.from({ length: 130 }, (_, i) =>
      entry(i + 1, [1, 10], 130 - i)), fits);
    expect(tileFull.selected).toHaveLength(128);
    expect([...tileFull.blocked.values()].every(reason => /128 objektů dlaždice 1\/10/.test(reason))).toBe(true);

    const many = Array.from({ length: 300 }, (_, i) => entry(i + 1, M09_TILES[i % 4], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(M09_FIRST_SLOT);
    expect(full.selected.at(-1).slot).toBe(M09_FIRST_SLOT + 255);
    expect(full.blocked.size).toBe(44);
  });
});
