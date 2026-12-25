import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, D02_FIRST_SLOT, D02_LIMITS, D02_TILES, D02_WALL_REJECTIONS, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p11-d02-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

const tiles = [
  [[11, 9], ['54-4', '55-4']],
  [[10, 11], ['55-4']],
  [[11, 10], ['54-4', '55-4']],
  [[11, 11], ['54-4', '55-4']],
];

describe('D02 · Praha 11, oddíl p11-02', () => {
  it('omezuje výběr na čtyři přidělené dlaždice a blok 46752–47007', () => {
    expect(D02_TILES).toEqual(tiles.map(([tile]) => tile));
    expect(D02_FIRST_SLOT).toBe(46752);
    expect(D02_LIMITS).toEqual({ slots: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [10, 10], 1)])).toThrow(/nepatří oddílu p11-02/);
    expect(D02_WALL_REJECTIONS.get(179636058)).toMatch(/ipr-gables.*index 75/);
  });

  it('přesně ověřuje listy IPR pro okno včetně stometrového lemu', () => {
    expect(LOD1_MARGIN).toBe(64);
    for (const [tile, sheets] of tiles) {
      const bounds = tileWindow(tile);
      expect(bounds).toEqual([tile[0] * 500 - 100, tile[1] * 500 - 100,
        tile[0] * 500 + 600, tile[1] * 500 + 600]);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([10, 10])).toThrow(/nepatří oddílu p11-02/);
  });

  it('přiděluje sloty souvisle podle pořadí dlaždic oddílu', () => {
    const result = assignSlots([
      entry('b', [10, 11], 1), entry('c', [11, 10], 1), entry('a', [11, 9], 1),
    ]);
    expect(result.map(row => [row.key, row.slot])).toEqual([['a', 46752], ['b', 46753], ['c', 46754]]);
  });

  it('vybírá společně podle přínosu/ceny a drží samostatnou mez LOD1 s rezervou 64', () => {
    const result = selectAcrossTiles([
      entry('a', [11, 9], 4, 1100, 400), entry('b', [11, 9], 3, 400, 1100),
      entry('lod0', [11, 9], 2, 600, 0), entry('lod1', [11, 9], 1, 0, 437),
      entry('other-tile', [10, 11], 0.5, 400, 400),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'other-tile']);
    expect(result.triangles.get('11/9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('10/11')).toEqual({ lod0: 400, lod1: 400, max: 400 });
    expect(result.blocked.get('lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([46752, 46753, 46754]);
  });

  it('hlídá BIN, fragmenty, oddíl 48 KiB a 128 slotů', () => {
    const bin = selectAcrossTiles([entry('bin', [11, 9], 1)], () => ({
      tiles: new Map([['t_11_9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);
    const fragments = selectAcrossTiles([entry('fragment', [11, 9], 1)], () => ({
      tiles: new Map([['t_11_9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);
    const part = selectAcrossTiles([entry('part', [11, 9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, i) => entry(i + 1, tiles[i % 4][0], 130 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(46752);
    expect(full.selected.at(-1).slot).toBe(46879);
    expect(full.blocked.size).toBe(2);
  });
});
