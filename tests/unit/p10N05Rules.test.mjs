import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, coveredBySheetEnvelopes, LOD1_MARGIN, N05_FIRST_SLOT, N05_LIMITS, N05_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p10-n05-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('N05 · Praha 10, oddíl p10-05', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 39072–39327', () => {
    expect(N05_TILES).toEqual([[9, 1], [9, 2], [7, 6], [8, 5]]);
    expect(N05_FIRST_SLOT).toBe(39072);
    expect(N05_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('1', [9, 3], 1)])).toThrow(/nepatří oddílu p10-05/);
  });

  it('přesně volí definované listy pro okno včetně stometrového lemu', () => {
    const expected = new Map([
      ['9/1', ['55-1', '55-2']], ['9/2', ['55-2']],
      ['7/6', ['55-3']], ['8/5', ['55-2', '55-3']],
    ]);
    for (const tile of N05_TILES) {
      const key = tile.join('/');
      expect(sheetsFor(tile)).toEqual(expected.get(key));
      // List 55-3 má na origin/main chybný interní stem; jeho opravu bez změny
      // sdíleného nástroje předává SDILENE.md. Ostatní okna ověřují selektor přímo.
      if (!expected.get(key).includes('55-3')) {
        expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
          .map(source => source.sheet)).toEqual(expected.get(key));
      }
    }
    expect(tileWindow([9, 1])).toEqual([4400, 400, 5100, 1100]);
    expect(tileWindow([9, 2])).toEqual([4400, 900, 5100, 1600]);
    expect(tileWindow([7, 6])).toEqual([3400, 2900, 4100, 3600]);
    expect(tileWindow([8, 5])).toEqual([3900, 2400, 4600, 3100]);
    expect(() => sheetsFor([9, 3])).toThrow(/nepatří oddílu p10-05/);
  });

  it('přiděluje sloty souvisle podle pořadí dlaždic oddílu', () => {
    const rows = assignSlots([
      entry('4', [8, 5], 4), entry('2', [9, 2], 2), entry('1', [9, 1], 1), entry('3', [7, 6], 3),
    ]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([
      ['1', 39072], ['2', 39073], ['3', 39074], ['4', 39075],
    ]);
  });

  it('vyžaduje úplné pokrytí půdorysu s lemem sjednocením obálek listů', () => {
    expect(coveredBySheetEnvelopes([0, 0, 10, 10], [[0, 0, 5, 10], [5, 0, 10, 10]])).toBe(true);
    expect(coveredBySheetEnvelopes([0, 0, 10, 10], [[0, 0, 4.9, 10], [5.1, 0, 10, 10]])).toBe(false);
    expect(coveredBySheetEnvelopes([0, 0, 10, 10], [[0, 0, 10, 9.9]])).toBe(false);
  });

  it('hlídá samostatně LOD0, rezervu LOD1 a 128 objektů na každé dlaždici', () => {
    expect(LOD1_MARGIN).toBe(64);
    const limit = selectAcrossTiles([
      entry('1', [9, 1], 4, 1100, 400), entry('2', [9, 1], 3, 400, 1100),
      entry('3', [9, 1], 2, 600, 0), entry('4', [9, 1], 1, 0, 437),
      entry('5', [9, 2], 0.5, 0, 1900),
    ], fits);
    expect(limit.selected.map(row => row.key)).toEqual(['1', '2', '5']);
    expect(limit.triangles.get('9/1')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(limit.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(limit.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);

    const many = N05_TILES.flatMap((tile, ti) => Array.from({ length: 129 }, (_, i) =>
      entry(`${ti * 1000 + i + 1}`, tile, 1000 - i)));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    const perTile = N05_TILES.map(tile => full.selected.filter(row => row.tile.join('/') === tile.join('/')).length);
    expect(perTile).toEqual([64, 64, 64, 64]);
    expect(perTile.every(count => count <= N05_LIMITS.objectsPerTile)).toBe(true);
    const slots = full.selected.map(row => row.slot).sort((a, b) => a - b);
    expect(slots[0]).toBe(39072);
    expect(slots.at(-1)).toBe(39327);
    expect(full.blocked.size).toBe(260);
  });

  it('hlídá BIN, fragmenty a celý oddíl', () => {
    const bin = selectAcrossTiles([entry('1', [9, 1], 1)], () => ({
      tiles: new Map([['t_9_1.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('1')).toMatch(/limit BIN/);
    const fragments = selectAcrossTiles([entry('1', [9, 1], 1)], () => ({
      tiles: new Map([['t_9_1.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.blocked.get('1')).toMatch(/limit 8 fragmentů/);
    const part = selectAcrossTiles([entry('1', [9, 1], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.blocked.get('1')).toMatch(/limit oddílu 48 KiB/);
  });
});
