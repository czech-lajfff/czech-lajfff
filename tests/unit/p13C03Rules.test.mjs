import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, C03_FIRST_SLOT, C03_LIMITS, C03_TILES, C03_WALL_REJECTIONS, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p13-c03-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

 describe('C03 · Praha 13, tři dlaždice', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 47264–47519', () => {
    expect(C03_TILES).toEqual([[-12, 10], [-11, 11], [-12, 11]]);
    expect(C03_FIRST_SLOT).toBe(47264);
    expect(C03_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(LOD1_MARGIN).toBe(64);
    expect(() => assignSlots([entry('wrong', [-12, 9], 1)])).toThrow(/nepatří oddílu p13-03/);
  });

  it('přesně ověřuje listy IPR pro celé okno se stometrovým lemem', () => {
    const expected = new Map([
      ['-12/10', ['59-3']], ['-11/11', ['59-3', '59-4']], ['-12/11', ['59-3', '59-4']],
    ]);
    for (const tile of C03_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(tileWindow([-12, 10])).toEqual([-6100, 4900, -5400, 5600]);
    expect(tileWindow([-11, 11])).toEqual([-5600, 5400, -4900, 6100]);
    expect(tileWindow([-12, 11])).toEqual([-6100, 5400, -5400, 6100]);
    expect(() => sheetsFor([-11, 10])).toThrow(/nepatří oddílu p13-03/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const result = assignSlots([
      entry('b', [-11, 11], 3), entry('c', [-12, 10], 2), entry('d', [-12, 11], 1),
    ]);
    expect(result.map(row => [row.key, row.slot])).toEqual([
      ['c', 47264], ['b', 47265], ['d', 47266],
    ]);
    expect(result.at(-1).slot).toBeLessThanOrEqual(47519);
  });

  it('ponechává na náhradní geometrii dvě střechy s nevyhovující stěnou IPR', () => {
    expect([...C03_WALL_REJECTIONS.keys()]).toEqual([89980405, 89980539]);
    expect([...C03_WALL_REJECTIONS.values()].every(reason => /ipr-gables\.test\.ts/.test(reason))).toBe(true);
  });

  it('omezuje LOD0/LOD1 samostatně pro každou dlaždici a rezervuje 64 tris pro LOD1', () => {
    const result = selectAcrossTiles([
      entry('lod0', [-12, 10], 6, 1100, 400), entry('lod1', [-12, 10], 5, 400, 1100),
      entry('over-lod0', [-12, 10], 4, 600, 0), entry('over-lod1', [-12, 10], 3, 0, 437),
      entry('other-tile', [-11, 11], 2, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0', 'lod1', 'other-tile']);
    expect(result.triangles.get('-12/10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-11/11')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100, ΔLOD1 1500/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('hlídá BIN, fragmenty, velikost oddílu i celý blok 256 slotů a 128 objektů na dlaždici', () => {
    const bin = selectAcrossTiles([entry('bin', [-12, 10], 1)], () => ({
      tiles: new Map([['t_-12_10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-12, 10], 1)], () => ({
      tiles: new Map([['t_-12_10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-12, 10], 1)], () => ({
      tiles: new Map(), partGzip: 48 * 1024 + 1,
    }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 258 }, (_, i) => entry(i + 1, C03_TILES[i % 3], 300 - i));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected[0].slot).toBe(47264);
    expect([...full.selected].sort((a, b) => a.slot - b.slot).at(-1).slot).toBe(47519);
    expect(full.blocked.size).toBe(2);
    expect([...full.blocked.values()].every(reason => /256 slotů/.test(reason))).toBe(true);

    const tileCap = selectAcrossTiles(Array.from({ length: 130 }, (_, i) =>
      entry(i + 1, [-12, 10], 130 - i)), fits);
    expect(tileCap.selected).toHaveLength(128);
    expect([...tileCap.blocked.values()].every(reason => /128 objektů dlaždice/.test(reason))).toBe(true);
  });
});
