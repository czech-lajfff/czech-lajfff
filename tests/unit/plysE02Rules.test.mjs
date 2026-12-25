import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, E02_BOUNDARY_SHA256, E02_FIRST_SLOT, E02_LAST_SLOT, E02_LIMITS, E02_TILES,
  LOD1_MARGIN, selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/plys-e02-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('E02 · Praha-Lysolaje, oddíl plys-02', () => {
  it('omezuje výběr na čtyři dlaždice a souvislý blok 41632–41887', () => {
    expect(E02_TILES).toEqual([[-8, -9], [-9, -9], [-10, -9], [-9, -10]]);
    expect(E02_FIRST_SLOT).toBe(41632);
    expect(E02_LAST_SLOT).toBe(E02_FIRST_SLOT + 255);
    expect(E02_BOUNDARY_SHA256).toBe('5ae0c7b3f704c49ed5c089ada78ef04553ea37ea8826ff1778e029e7c0cb6c27');
    expect(E02_LIMITS).toEqual({ objectsPerTile: 128, slots: 256, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => assignSlots([entry('wrong', [1, 1], 1)])).toThrow(/nepatří oddílu plys-02/);
  });

  it('vybírá přesné listy okna včetně stometrového lemu', () => {
    const expected = new Map(E02_TILES.map(tile => [`${tile[0]}/${tile[1]}`, ['28-8', '28-9']]));
    expect(tileWindow([-8, -9])).toEqual([-4100, -4600, -3400, -3900]);
    expect(tileWindow([-9, -10])).toEqual([-4600, -5100, -3900, -4400]);
    for (const tile of E02_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(['28-8', '28-9']);
    }
    expect(() => sheetsFor([-7, -9])).toThrow(/nepatří oddílu plys-02/);
  });

  it('přiděluje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const assigned = assignSlots([
      entry('last', [-9, -10], 1), entry('west', [-9, -9], 2), entry('first', [-8, -9], 3),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['first', 41632], ['west', 41633], ['last', 41634],
    ]);
  });

  it('počítá ΔLOD0 a ΔLOD1 samostatně pro každou dlaždici a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('lod0-a', [-8, -9], 5, 1100, 400),
      entry('lod1-a', [-8, -9], 4, 400, 1100),
      entry('over-lod0', [-8, -9], 3, 600, 0),
      entry('over-lod1', [-8, -9], 2, 0, 437),
      entry('other-tile', [-9, -9], 1, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['lod0-a', 'lod1-a', 'other-tile']);
    expect(result.triangles.get('-8/-9')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-9/-9')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-lod0')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-lod1')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([41632, 41633, 41634]);
  });

  it('omezuje počet objektů na dlaždici a kapacitu bloku slotů', () => {
    const tooManyOnTile = Array.from({ length: 130 }, (_, i) => entry(i + 1, [-8, -9], 130 - i));
    const tileLimited = selectAcrossTiles(tooManyOnTile, fits);
    expect(tileLimited.selected).toHaveLength(128);
    expect(tileLimited.selected.at(-1).slot).toBe(41759);
    expect(tileLimited.blocked.size).toBe(2);
    expect([...tileLimited.blocked.values()].every(reason => /128 objektů/.test(reason))).toBe(true);

    const acrossSection = Array.from({ length: 260 }, (_, i) =>
      entry(i + 1, E02_TILES[i % E02_TILES.length], 260 - i));
    const full = selectAcrossTiles(acrossSection, fits);
    expect(full.selected).toHaveLength(256);
    expect(full.selected.every(row => row.slot >= E02_FIRST_SLOT && row.slot <= E02_LAST_SLOT)).toBe(true);
    expect(full.selected.at(-1).slot).toBe(E02_LAST_SLOT);
    expect(full.blocked.size).toBe(4);
    expect([...full.blocked.values()].every(reason => /bloku 256 slotů/.test(reason))).toBe(true);
  });

  it('hlídá BIN, fragmenty a 48 KiB oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [-8, -9], 1)], () => ({
      tiles: new Map([['t_-8_-9.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-8, -9], 1)], () => ({
      tiles: new Map([['t_-8_-9.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-8, -9], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
