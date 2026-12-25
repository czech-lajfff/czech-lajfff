import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, O03_DRAW_CALL_POLICIES, O03_FIRST_SLOT, O03_LAST_SLOT, O03_LIMITS, O03_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p9-o03-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });
const bboxStreams = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/bbox-streams.json', import.meta.url)));

describe('O03 · Praha 9, oddíl p9-03', () => {
  it('drží přidělené dlaždice a blok 43680–43935 beze změny', () => {
    expect(O03_TILES).toEqual([[11, -4], [9, -8], [10, -7], [11, -5]]);
    expect(O03_FIRST_SLOT).toBe(43680);
    expect(O03_LAST_SLOT).toBe(43935);
    expect(O03_LIMITS).toEqual({ slots: 256, tileObjects: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const stream = bboxStreams.streams.find(row => row.stream === 'O03');
    expect(stream).toMatchObject({ section: 'p9-03', districtCode: 500216,
      slots: [43680, 43935], tiles: O03_TILES });
    expect(() => assignSlots([entry('wrong', [10, -6], 1)])).toThrow(/nepatří oddílu p9-03/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(i, O03_TILES[i % 4], 1))))
      .toThrow(/přesahuje blok 43680–43935/);
  });

  it('přesně ověřuje okna a všechny listy včetně lemu 100 m', () => {
    const expected = new Map([
      ['11/-4', ['54-0', '54-1']],
      ['9/-8', ['24-9', '25-9', '54-0', '55-0']],
      ['10/-7', ['54-0', '55-0']],
      ['11/-5', ['54-0']],
    ]);
    const bounds = new Map([
      ['11/-4', [5400, -2100, 6100, -1400]],
      ['9/-8', [4400, -4100, 5100, -3400]],
      ['10/-7', [4900, -3600, 5600, -2900]],
      ['11/-5', [5400, -2600, 6100, -1900]],
    ]);
    for (const tile of O03_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(tileWindow(tile)).toEqual(bounds.get(label));
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual([...expected.get(label)].sort());
    }
    expect(() => sheetsFor([12, -4])).toThrow(/nepatří oddílu p9-03/);
  });

  it('řadí souvislé sloty podle dlaždic přidělení a zachovává pořadí uvnitř dlaždice', () => {
    const rows = assignSlots([
      entry('x', [10, -7], 1), entry('a', [11, -4], 2), entry('y', [10, -7], 3),
      entry('b', [9, -8], 4), entry('c', [11, -5], 5),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['a', 43680], ['b', 43681], ['x', 43682], ['y', 43683], ['c', 43684],
    ]);
  });

  it('počítá odděleně oba LODy a drží rezervu 64 tris pouze pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const tile = O03_TILES[0];
    const result = selectAcrossTiles([
      entry('lod0', tile, 5, 1100, 400), entry('lod1', tile, 4, 400, 1100),
      entry('other-tile', O03_TILES[1], 3, 100, 200),
      entry('over-lod0', tile, 2, 600, 0), entry('over-lod1', tile, 1, 0, 437),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('11/-4')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('9/-8')).toEqual({ lod0: 100, lod1: 200, max: 200 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([43680, 43681, 43682]);
  });

  it('zachovává +0 draw callů v měřeném kvadrantu 11/−5', () => {
    expect(O03_DRAW_CALL_POLICIES).toEqual([{
      tile: '11/-5', centerBounds: [5500, -2500, 5750, -2250], maxObjects: 12,
      reason: 'A/B celé dlaždice 11/−5, pohled den: skupina nových střech v kvadrantu 0 zvýšila volání 2→3; ' +
        'kvadrant zůstává na OSM, aby se zachovalo +0 draw callů.',
    }]);
    const candidates = Array.from({ length: 13 }, (_, i) => entry(`guard-${i}`, [11, -5], 13 - i));
    const result = selectAcrossTiles(candidates, fits);
    expect(result.selected).toHaveLength(12);
    expect(result.blocked.get('guard-12')).toMatch(/limit 12 střech na dlaždici 11\/\-5 kvůli \+0 draw callům/);
  });

  it('hlídá 128 objektů na dlaždici, blok slotů, BIN, fragmenty a oddíl', () => {
    const perTile = Array.from({ length: 129 }, (_, i) => entry(`tile-${i}`, O03_TILES[0], 130 - i));
    const limitedTile = selectAcrossTiles(perTile, fits);
    expect(limitedTile.selected).toHaveLength(128);
    expect(limitedTile.blocked.get('tile-128')).toMatch(/limit 128 objektů na dlaždici 11\/−4|limit 128 objektů na dlaždici 11\/\-4/);

    const slotTiles = O03_TILES.slice(0, 3);
    const many = Array.from({ length: 257 }, (_, i) => entry(i, slotTiles[i % slotTiles.length], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(O03_FIRST_SLOT);
    expect(full.selected.at(-1).slot).toBe(O03_LAST_SLOT);
    expect(full.blocked.get(256)).toMatch(/limit 256 slotů bloku 43680–43935/);

    const bin = selectAcrossTiles([entry('bin', O03_TILES[0], 1)], () => ({
      tiles: new Map([['t_11_-4.bin', { binGzip: 16 * 1024 + 1, fragments: 0, objects: 1 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', O03_TILES[0], 1)], () => ({
      tiles: new Map([['t_11_-4.bin', { binGzip: 10, fragments: 9, objects: 1 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', O03_TILES[0], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
