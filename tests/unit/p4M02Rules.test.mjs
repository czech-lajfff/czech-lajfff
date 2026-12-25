import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, boxCoveredByExtents, LOD1_MARGIN, P4_M02_FIRST_SLOT, P4_M02_LIMITS, P4_M02_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m02-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });
const expectedSheets = new Map([
  ['1/6', ['56-2', '56-3', '57-2', '57-3']],
  ['2/6', ['56-2', '56-3']],
  ['3/6', ['56-3']],
  ['-1/7', ['57-3']],
]);

describe('M02 · Praha 4, čtyři dlaždice', () => {
  it('odpovídá strojovému přidělení M02 a používá blok 36768–37023', () => {
    const streams = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/bbox-streams.json', import.meta.url), 'utf8'));
    const assigned = streams.streams.find(stream => stream.stream === 'M02');
    expect(assigned).toMatchObject({ section: 'p4-02', districtCode: 500119,
      slots: [36768, 37023], tiles: P4_M02_TILES });
    expect(P4_M02_TILES).toEqual([[1, 6], [2, 6], [3, 6], [-1, 7]]);
    expect(P4_M02_FIRST_SLOT).toBe(36768);
    expect(P4_M02_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('1', [4, 6], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-02/);
  });

  it('ověřuje přesné listy pro celé okno včetně stometrového lemu', () => {
    const windows = new Map([
      ['1/6', [400, 2900, 1100, 3600]], ['2/6', [900, 2900, 1600, 3600]],
      ['3/6', [1400, 2900, 2100, 3600]], ['-1/7', [-600, 3400, 100, 4100]],
    ]);
    for (const tile of P4_M02_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(tileWindow(tile)).toEqual(windows.get(label));
      expect(sheetsFor(tile)).toEqual(expectedSheets.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expectedSheets.get(label));
    }
    expect(() => sheetsFor([0, 6])).toThrow(/nepatří oddílu p4-02/);
  });

  it('nepřijímá půdorys mimo sjednocení obálek listů IPR', () => {
    expect(boxCoveredByExtents([0, 0, 10, 10], [[0, 0, 6, 10], [4, 0, 10, 10]])).toBe(true);
    expect(boxCoveredByExtents([0, 0, 10, 10], [[0, 0, 4.9, 10], [5.1, 0, 10, 10]])).toBe(false);
    expect(boxCoveredByExtents([0, 0, 10, 10], [])).toBe(false);
  });

  it('přiděluje sloty souvisle od začátku bloku, nejprve podle pořadí dlaždic', () => {
    const selected = assignSlots([
      entry('3', [-1, 7], 3), entry('2', [2, 6], 2), entry('1', [1, 6], 1),
    ]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['1', 36768], ['2', 36769], ['3', 36770],
    ]);
  });

  it('počítá LOD0 a LOD1 odděleně pro každou dlaždici a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('1', [1, 6], 4, 1100, 400), entry('2', [1, 6], 3, 400, 1100),
      entry('3', [1, 6], 2, 600, 0), entry('4', [1, 6], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['1', '2']);
    expect(result.triangles.get('1/6')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([36768, 36769]);
  });

  it('omezuje každý BIN, fragmenty, oddíl a počet objektů na dlaždici', () => {
    const bin = selectAcrossTiles([entry('1', [1, 6], 1)], () => ({
      tiles: new Map([['t_1_6.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('2', [1, 6], 1)], () => ({
      tiles: new Map([['t_1_6.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('2')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('3', [1, 6], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('3')).toMatch(/limit oddílu 48 KiB/);

    const crowded = Array.from({ length: 129 }, (_, i) => entry(String(i + 1), [1, 6], 129 - i));
    const capped = selectAcrossTiles(crowded, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.selected.at(-1).slot).toBe(36895);
    expect(capped.blocked.get('129')).toMatch(/limit 128 objektů dlaždice 1\/6/);
  });

  it('zastaví výběr přesně na konci 256slotového bloku', () => {
    const many = Array.from({ length: 260 }, (_, i) => entry(i + 1, P4_M02_TILES[i % 4], 260 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(Math.min(...full.selected.map(row => row.slot))).toBe(36768);
    expect(Math.max(...full.selected.map(row => row.slot))).toBe(37023);
    expect(full.blocked.size).toBe(4);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
