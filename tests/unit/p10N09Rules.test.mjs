import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N09_FIRST_SLOT, N09_LIMITS, N09_TILES,
  rectangleCoveredByExtents, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n09-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N09 · Praha 10, čtyři dlaždice', () => {
  it('používá jen přidělené dlaždice a souvislý blok 43168–43423', () => {
    expect(N09_TILES).toEqual([[11, 2], [10, 5], [11, 3], [9, 7]]);
    expect(N09_FIRST_SLOT).toBe(43168);
    expect(LOD1_MARGIN).toBe(64);
    expect(N09_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [10, 4], 1)])).toThrow(/nepatří oddílu p10-09/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(i, N09_TILES[i % 4], 1))))
      .toThrow(/Blok slotů 43168–43423 je plný/);
  });

  it('ověřuje přesné listy každého okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['11/2', { bounds: [5400, 900, 6100, 1600], sheets: ['54-2', '55-2'] }],
      ['10/5', { bounds: [4900, 2400, 5600, 3100], sheets: ['55-3'] }],
      ['11/3', { bounds: [5400, 1400, 6100, 2100], sheets: ['54-2', '55-2'] }],
      ['9/7', { bounds: [4400, 3400, 5100, 4100], sheets: ['55-3'] }],
    ]);
    for (const tile of N09_TILES) {
      const label = `${tile[0]}/${tile[1]}`, { bounds, sheets } = expected.get(label);
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([11, 4])).toThrow(/nepatří oddílu p10-09/);
  });

  it('ponechá půdorys na náhradě, pokud jeho lem není celý uvnitř obálek listů IPR', () => {
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 5, 10], [5, 0, 10, 10]])).toBe(true);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 4, 10], [5, 0, 10, 10]])).toBe(false);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [[0, 0, 10, 4], [0, 6, 10, 10]])).toBe(false);
    expect(rectangleCoveredByExtents([0, 0, 10, 10], [])).toBe(false);
    expect(() => rectangleCoveredByExtents([1, 0, 0, 10], [])).toThrow(/Neplatná obálka/);
  });

  it('přiřazuje sloty souvisle v pořadí dlaždic z přidělení N09', () => {
    const assigned = assignSlots([
      entry('b', [10, 5], 3), entry('c', [11, 2], 2), entry('d', [9, 7], 1), entry('e', [11, 3], 4),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['c', 43168], ['b', 43169], ['e', 43170], ['d', 43171],
    ]);
  });

  it('počítá LOD0 a LOD1 nezávisle pro každou dlaždici a drží rezervu 64', () => {
    const result = selectAcrossTiles([
      entry('a', [11, 2], 4, 1100, 400), entry('b', [11, 2], 3, 400, 1100),
      entry('lod0', [11, 2], 2, 600, 0), entry('lod1', [11, 2], 1, 0, 437),
      entry('other-tile', [10, 5], 0.5, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('11/2')).toEqual({ lod0: 1500, lod1: 1500, objects: 2, max: 1500 });
    expect(result.triangles.get('10/5')).toEqual({ lod0: 1900, lod1: 1900, objects: 1, max: 1900 });
    expect(result.blocked.get('lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([43168, 43169, 43170]);
  });

  it('hlídá BIN, fragmenty, velikost oddílu a limity 128 objektů na dlaždici i 256 slotů', () => {
    const blockedBin = selectAcrossTiles([entry('bin', [11, 2], 1)], () => ({
      tiles: new Map([['t_11_2.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(blockedBin.selected).toHaveLength(0);
    expect(blockedBin.blocked.get('bin')).toMatch(/limit BIN/);

    const blockedFragments = selectAcrossTiles([entry('fragment', [11, 2], 1)], () => ({
      tiles: new Map([['t_11_2.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(blockedFragments.selected).toHaveLength(0);
    expect(blockedFragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const blockedPart = selectAcrossTiles([entry('part', [11, 2], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(blockedPart.selected).toHaveLength(0);
    expect(blockedPart.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const sameTile = Array.from({ length: 129 }, (_, i) => entry(`tile-${i}`, [11, 2], 200 - i));
    const tileCap = selectAcrossTiles(sameTile, fits);
    expect(tileCap.selected).toHaveLength(128);
    expect([...tileCap.blocked.values()]).toEqual(['limit 128 objektů dlaždice 11/2']);

    const many = Array.from({ length: 257 }, (_, i) => entry(i, N09_TILES[i % 4], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected.every(row => row.slot >= 43168 && row.slot <= 43423)).toBe(true);
    expect(full.selected.at(-1).slot).toBe(43423);
    expect(full.blocked.size).toBe(1);
    expect([...full.blocked.values()]).toEqual(['limit 256 slotů oddílu']);
  });
});
