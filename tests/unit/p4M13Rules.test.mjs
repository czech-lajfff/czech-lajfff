import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import { parseBatch } from '../../tools/ipr-3d/batches.mjs';
import {
  assignSlots, LOD1_MARGIN, M13_FIRST_SLOT, M13_GABLE_REJECTED_OSM_IDS, M13_LIMITS, M13_MEASURED_TRIMS, M13_TILES,
  M13_RIDGELESS_REJECTED_OSM_IDS,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p4-m13-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('M13 · Praha 4, čtyři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a blok 43424–43679', () => {
    expect(M13_TILES).toEqual([[3, 11], [8, 8], [7, 9], [4, 11]]);
    expect(M13_FIRST_SLOT).toBe(43424);
    expect(LOD1_MARGIN).toBe(64);
    expect(M13_GABLE_REJECTED_OSM_IDS).toEqual([61596280]);
    expect(M13_RIDGELESS_REJECTED_OSM_IDS).toEqual([90467606]);
    expect(M13_MEASURED_TRIMS).toHaveLength(6);
    expect(M13_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [2, 0], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu p4-13/);
  });

  it('přesně ověřuje listy okna včetně stometrového lemu', () => {
    const expected = new Map([
      ['3/11', ['56-4']], ['8/8', ['55-3', '55-4']],
      ['7/9', ['55-3', '55-4', '56-3', '56-4']], ['4/11', ['56-4']],
    ]);
    for (const tile of M13_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([3, 11])).toEqual([1400, 5400, 2100, 6100]);
    expect(tileWindow([8, 8])).toEqual([3900, 3900, 4600, 4600]);
    expect(tileWindow([7, 9])).toEqual([3400, 4400, 4100, 5100]);
    expect(tileWindow([4, 11])).toEqual([1900, 5400, 2600, 6100]);
    expect(() => sheetsFor([3, 10])).toThrow(/nepatří oddílu p4-13/);
  });

  it('přiřazuje sloty souvisle od začátku bloku a v pořadí dlaždic oddílu', () => {
    const result = assignSlots([
      entry('b', [8, 8], 3), entry('c', [3, 11], 2), entry('d', [4, 11], 1),
    ]);
    expect(result.map(row => [row.key, row.slot])).toEqual([
      ['c', 43424], ['b', 43425], ['d', 43426],
    ]);
  });

  it('ověřuje vlastní čtyři dávky a jejich souvislé sloty', () => {
    const rows = M13_TILES.flatMap(tile => {
      const name = `batches/t_${tile[0]}_${tile[1]}.json`;
      const value = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/${name}`, import.meta.url), 'utf8'));
      return parseBatch(name.slice('batches/'.length), value).buildings;
    });
    expect(rows).toHaveLength(147);
    expect(rows.map(row => row.slot)).toEqual(Array.from({ length: 147 }, (_, i) => M13_FIRST_SLOT + i));
    expect(rows.at(-1).slot).toBe(43570);
  });

  it('počítá LOD0 a LOD1 zvlášť, s rezervou LOD1 64 a limitem 128 objektů na dlaždici', () => {
    const candidates = [
      entry('lod0', [3, 11], 5, 1100, 400), entry('lod1', [3, 11], 4, 400, 1100),
      entry('too-much-lod0', [3, 11], 3, 600, 0), entry('too-much-lod1', [3, 11], 2, 0, 437),
      entry('other-tile', [8, 8], 1, 2000, 1936),
    ];
    const result = selectAcrossTiles(candidates, fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('3/11')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('8/8')).toEqual({ lod0: 2000, lod1: 1936, max: 2000 });
    expect(result.blocked.get('too-much-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('too-much-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);

    const fullTile = [
      ...Array.from({ length: 130 }, (_, i) => entry(`a${i}`, [3, 11], 300 - i)),
      ...Array.from({ length: 130 }, (_, i) => entry(`b${i}`, [8, 8], 100 - i)),
    ];
    const full = selectAcrossTiles(fullTile, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected.filter(row => row.tile.join('/') === '3/11')).toHaveLength(128);
    expect(full.selected.filter(row => row.tile.join('/') === '8/8')).toHaveLength(128);
    expect(full.selected[0].slot).toBe(43424);
    expect(full.selected.at(-1).slot).toBe(43679);
    expect([...full.blocked.values()].filter(reason => /128 objektů/.test(reason))).toHaveLength(2);
    expect([...full.blocked.values()].filter(reason => /256 slotů/.test(reason))).toHaveLength(2);
  });

  it('hlídá BIN, úlomky a velikost oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [3, 11], 1)], () => ({
      tiles: new Map([['t_3_11.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [3, 11], 1)], () => ({
      tiles: new Map([['t_3_11.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [3, 11], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
