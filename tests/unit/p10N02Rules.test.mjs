import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, N02_FIRST_SLOT, N02_LIMITS, N02_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n02-rules.mjs';

const entry = (key, tile, benefitPerCost = 1, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N02 · Praha 10, oddíl p10-02', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 37024–37279', () => {
    expect(N02_TILES).toEqual([[5, 4], [6, 3], [5, 5], [6, 4]]);
    expect(N02_FIRST_SLOT).toBe(37024);
    expect(N02_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('1', [4, 4]);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p10-02/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['5/4', ['55-2', '55-3', '56-2', '56-3']],
      ['6/3', ['55-2', '56-2']],
      ['5/5', ['55-3', '56-2', '56-3']],
      ['6/4', ['55-2', '55-3', '56-2', '56-3']],
    ]);
    for (const tile of N02_TILES) {
      const label = tile.join('/');
      const sheets = sheetsFor(tile);
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets }).map(source => source.sheet).sort())
        .toEqual(expected.get(label).sort());
    }
    expect(tileWindow([5, 4])).toEqual([2400, 1900, 3100, 2600]);
    expect(() => sheetsFor([4, 4])).toThrow(/nepatří oddílu p10-02/);
  });

  it('přiděluje sloty souvisle od 37024 v pořadí dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('10', [6, 3]), entry('11', [5, 4]), entry('12', [6, 4]), entry('13', [5, 5]),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['11', 37024], ['10', 37025], ['13', 37026], ['12', 37027],
    ]);
  });

  it('řadí společně podle přínosu, ale drží trojúhelníky odděleně po dlaždicích i LOD', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0-a', [5, 4], 4, 1100, 400), entry('lod1-a', [5, 4], 3, 400, 1100),
      entry('other-tile', [6, 3], 2, 1900, 1900),
      entry('over-lod0', [5, 4], 1, 600, 0), entry('over-lod1', [5, 4], 0.5, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0-a', 'lod1-a', 'other-tile']);
    expect(result.triangles.get('5/4')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('6/3')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('hlídá 128 objektů na dlaždici, fragmenty, BIN, oddíl i celý slotový blok', () => {
    const perTile = selectAcrossTiles(Array.from({ length: 130 }, (_, i) =>
      entry(`p${i}`, [5, 4], 130 - i)), fits);
    expect(perTile.selected).toHaveLength(128);
    expect(perTile.selected.at(-1).slot).toBe(37151);
    expect(perTile.blocked.size).toBe(2);
    expect(perTile.blocked.get('p128')).toMatch(/128 objektů dlaždice/);

    const bin = selectAcrossTiles([entry('bin', [5, 4])], () => ({
      tiles: new Map([['t_5_4.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [5, 4])], () => ({
      tiles: new Map([['t_5_4.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [5, 4])], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 260 }, (_, i) => entry(`a${i}`, N02_TILES[i % N02_TILES.length], 260 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(37024);
    expect(Math.max(...full.selected.map(row => row.slot))).toBe(37279);
    expect(full.blocked.size).toBe(4);
  });
});
