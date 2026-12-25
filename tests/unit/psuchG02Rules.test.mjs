import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, G02_FIRST_SLOT, G02_LIMITS, G02_TILES, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/psuch-g02-rules.mjs';

const entry = (key, tile, benefitPerCost = 1, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('G02 · Praha-Suchdol, oddíl psuch-02', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 44448–44703', () => {
    expect(G02_TILES).toEqual([[-7, -11], [-8, -11], [-9, -11]]);
    expect(G02_FIRST_SLOT).toBe(44448);
    expect(G02_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [0, 0]);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu psuch-02/);
  });

  it('přesně volí definované listy pro 100m lem každého okna', () => {
    expect(tileWindow([-7, -11])).toEqual([-3600, -5600, -2900, -4900]);
    expect(tileWindow([-8, -11])).toEqual([-4100, -5600, -3400, -4900]);
    expect(tileWindow([-9, -11])).toEqual([-4600, -5600, -3900, -4900]);
    expect(sheetsFor([-7, -11])).toEqual(['27-8', '28-8']);
    expect(sheetsFor([-8, -11])).toEqual(['28-8']);
    expect(sheetsFor([-9, -11])).toEqual(['28-8']);
    for (const tile of G02_TILES) expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
      .map(source => source.sheet)).toEqual(sheetsFor(tile));
    expect(() => sheetsFor([-6, -11])).toThrow(/nepatří oddílu psuch-02/);
  });

  it('přiděluje sloty souvisle od 44448 a v pořadí dlaždic oddílu', () => {
    const assigned = assignSlots([
      entry('later-tile', [-8, -11]), entry('first-tile-a', [-7, -11]), entry('first-tile-b', [-7, -11]),
      entry('last-tile', [-9, -11]),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['first-tile-a', 44448], ['first-tile-b', 44449], ['later-tile', 44450], ['last-tile', 44451],
    ]);
  });

  it('počítá LOD0 a LOD1 odděleně pro dlaždici a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a0', [-7, -11], 4, 1100, 400), entry('a1', [-7, -11], 3, 400, 1100),
      entry('over0', [-7, -11], 2, 600, 0), entry('over1', [-7, -11], 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a0', 'a1']);
    expect(result.triangles.get('-7/-11')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.blocked.get('over0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over1')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('vynucuje 128 objektů na dlaždici, 256 slotů oddílu, BIN, fragmenty a 48 KiB oddílu', () => {
    const tooManyOneTile = Array.from({ length: 129 }, (_, i) => entry(`a${i}`, [-7, -11], 200 - i));
    const perTile = selectAcrossTiles(tooManyOneTile, fits);
    expect(perTile.selected).toHaveLength(128);
    expect(perTile.blocked.get('a128')).toMatch(/limit 128 objektů dlaždice/);

    const across = Array.from({ length: 257 }, (_, i) => entry(`b${i}`, G02_TILES[i % 3], 300 - i));
    const slotFull = selectAcrossTiles(across, fits);
    expect(slotFull.selected).toHaveLength(256);
    expect(slotFull.selected.at(-1).slot).toBe(44703);
    expect([...slotFull.blocked.values()]).toContain('limit bloku 44448–44703 (256 slotů)');

    const bin = selectAcrossTiles([entry('bin', [-7, -11])], () => ({
      tiles: new Map([['t_-7_-11.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-7, -11])], () => ({
      tiles: new Map([['t_-7_-11.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-7, -11])], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
