import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, O05_BOUNDARY_SHA256, O05_FIRST_SLOT, O05_LIMITS, O05_TILES, O05_WALL_REJECTIONS,
  selectAcrossTiles, sheetsFor, tileWindow, trimLast, withinSheetUnion,
} from '../../tools/ipr-3d/p9-o05-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('O05 · Praha 9, tři dlaždice p9-05', () => {
  it('používá jen přidělené dlaždice a blok slotů 45984–46239', () => {
    expect(O05_TILES).toEqual([[10, -9], [11, -8], [11, -9]]);
    expect(O05_FIRST_SLOT).toBe(45984);
    expect(O05_BOUNDARY_SHA256).toBe('3ebbc9e5843ea0d9f15fb00f477ded03e41b8db482407e90321afe8cfc61ee97');
    expect(LOD1_MARGIN).toBe(64);
    expect(O05_WALL_REJECTIONS.get(8035440)).toMatch(/ipr-gables\.test\.ts/);
    expect(O05_LIMITS).toEqual({ slots: 256, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [10, -8], 1)])).toThrow(/nepatří oddílu p9-05/);
  });

  it('přesně ověřuje listy celého okna včetně stometrového lemu', () => {
    const cases = [
      { tile: [10, -9], bounds: [4900, -4600, 5600, -3900], sheets: ['24-9'] },
      { tile: [11, -8], bounds: [5400, -4100, 6100, -3400], sheets: ['24-9', '54-0'] },
      { tile: [11, -9], bounds: [5400, -4600, 6100, -3900], sheets: ['24-9'] },
    ];
    for (const { tile, bounds, sheets } of cases) {
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([12, -9])).toThrow(/nepatří oddílu p9-05/);
  });

  it('vyžaduje úplné pokrytí půdorysu s lemem sjednocením obálek listů', () => {
    expect(withinSheetUnion([0, 0, 10, 10], [[0, 0, 5, 10], [5, 0, 10, 10]])).toBe(true);
    expect(withinSheetUnion([0, 0, 10, 10], [[0, 0, 4, 10], [5, 0, 10, 10]])).toBe(false);
    expect(withinSheetUnion([0, 0, 10, 10], [[0, 0, 10, 4], [0, 6, 10, 10]])).toBe(false);
  });

  it('přiřazuje souvislé sloty od začátku bloku, nejprve podle pořadí dlaždic', () => {
    const result = assignSlots([
      entry('later-tile', [11, -9], 3), entry('first-tile', [10, -9], 2),
      entry('middle-tile', [11, -8], 1),
    ]);
    expect(result.map(row => [row.key, row.slot])).toEqual([
      ['first-tile', 45984], ['middle-tile', 45985], ['later-tile', 45986],
    ]);
  });

  it('po měření odebere jen střechy z konce pořadí dlaždice a znovu zhutní sloty', () => {
    const initial = assignSlots([
      entry('a', [10, -9], 4), entry('b', [11, -8], 3),
      entry('c', [11, -9], 2), entry('d', [11, -9], 1),
    ]);
    const { selected, removed } = trimLast(initial, [11, -9], 1);
    expect(removed.map(row => [row.key, row.slot])).toEqual([['d', 45987]]);
    expect(selected.map(row => [row.key, row.slot])).toEqual([
      ['a', 45984], ['b', 45985], ['c', 45986],
    ]);
    expect(() => trimLast(initial, [10, -9], 2)).toThrow(/vybráno je jich 1/);
    expect(() => trimLast(initial, [10, -9], -1)).toThrow(/nezáporné celé číslo/);
  });

  it('počítá rozpočty LOD0/LOD1 zvlášť pro každou dlaždici a drží rezervu LOD1 64', () => {
    const result = selectAcrossTiles([
      entry('a', [10, -9], 4, 1100, 400),
      entry('b', [10, -9], 3, 400, 1100),
      entry('c', [10, -9], 2, 600, 0),
      entry('d', [11, -8], 2.5, 1900, 1900),
      entry('e', [11, -8], 1, 0, 37),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'd']);
    expect(result.triangles.get('10/-9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('11/-8')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('e')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([45984, 45985, 45986]);
  });

  it('hlídá fragmenty, gzip BIN i oddílu a konec bloku 256 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [10, -9], 1)], () => ({
      tiles: new Map([['t_10_-9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [10, -9], 1)], () => ({
      tiles: new Map([['t_10_-9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [10, -9], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 258 }, (_, i) => entry(i + 1, O05_TILES[i % O05_TILES.length], 258 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(45984);
    expect(full.selected.at(-1).slot).toBe(46239);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);
  });
});
