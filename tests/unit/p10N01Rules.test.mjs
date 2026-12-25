import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N01_FIRST_SLOT, N01_LIMITS, N01_TILES,
  N01_WALL_REJECTIONS, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key) || 1, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N01 · Praha 10, p10-01', () => {
  it('omezuje výběr na čtyři přidělené dlaždice a blok 36000–36255', () => {
    expect(N01_TILES).toEqual([[4, 3], [4, 4], [5, 3], [4, 5]]);
    expect(N01_FIRST_SLOT).toBe(36000);
    expect(N01_LIMITS).toEqual({ slotsPerTile: 128, slotBlock: 256, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('9', [4, 6], 1)])).toThrow(/nepatří oddílu p10-01/);
  });

  it('ponechává střechu s chybně orientovanými stěnami na náhradní geometrii', () => {
    expect(N01_WALL_REJECTIONS.get(49730212)).toMatch(/ipr-gables\.test\.ts.*LOD0.*LOD1/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['4/3', ['56-2']], ['4/4', ['56-2']], ['5/3', ['55-2', '56-2']], ['4/5', ['56-2', '56-3']],
    ]);
    for (const tile of N01_TILES) {
      const label = tile.join('/'), sheets = sheetsFor(tile);
      expect(tileWindow(tile)).toEqual([tile[0] * 500 - 100, tile[1] * 500 - 100,
        tile[0] * 500 + 600, tile[1] * 500 + 600]);
      expect(sheets).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => buildingSheetSources({ tile: [5, 3], bounds: tileWindow([5, 3]), sheets: ['56-2'] }))
      .toThrow(/chybí list IPR 55-2/);
    expect(() => buildingSheetSources({ tile: [4, 5], bounds: tileWindow([4, 5]), sheets: ['56-2', '56-3', '55-3'] }))
      .toThrow(/mimo okno/);
    expect(() => sheetsFor([4, 6])).toThrow(/nepatří oddílu p10-01/);
  });

  it('přiděluje souvislé sloty podle pevného pořadí dlaždic', () => {
    const rows = assignSlots([
      entry('30', [5, 3], 8), entry('10', [4, 3], 4), entry('20', [4, 4], 3), entry('40', [4, 5], 2),
    ]);
    expect(rows.map(row => [row.tile.join('/'), row.slot])).toEqual([
      ['4/3', 36000], ['4/4', 36001], ['5/3', 36002], ['4/5', 36003],
    ]);
  });

  it('sdílí pořadí přínos/cena, ale odděleně drží LOD0, LOD1 a rezervu 64 tris na dlaždici', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('1', [4, 3], 10, 1100, 400), entry('2', [4, 3], 8, 400, 1100),
      entry('3', [4, 3], 6, 600, 0), entry('4', [4, 3], 4, 0, 437),
      entry('5', [4, 4], 7, 0, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['1', '2', '5']);
    expect(result.triangles.get('4/3')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('4/4')).toEqual({ lod0: 0, lod1: 1900, max: 1900 });
    expect(result.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('hlídá BIN, fragmenty, oddíl, 128 objektů na dlaždici a celý blok slotů', () => {
    const bin = selectAcrossTiles([entry('1', [4, 3], 1)], () => ({
      tiles: new Map([['t_4_3.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('1', [4, 3], 1)], () => ({
      tiles: new Map([['t_4_3.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.blocked.get('1')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('1', [4, 3], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.blocked.get('1')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 129 }, (_, i) => entry(String(i + 1), [4, 3], 1000 - i));
    const capped = selectAcrossTiles(many, fits);
    expect(capped.selected).toHaveLength(128);
    expect(capped.blocked.get('129')).toMatch(/limit 128 objektů dlaždice 4\/3/);

    const allTiles = N01_TILES.flatMap((tile, ti) => Array.from({ length: 65 }, (_, i) =>
      entry(String(ti * 100 + i + 1), tile, 1000 - ti * 65 - i)));
    const full = selectAcrossTiles(allTiles, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(36000);
    expect(full.selected.at(-1).slot).toBe(36255);
    expect(full.blocked.size).toBe(4);
  });
});
