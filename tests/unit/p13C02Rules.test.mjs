import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, P13C02_FIRST_SLOT, P13C02_LIMITS, P13C02_REJECTIONS, P13C02_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p13-c02-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key), benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('C02 · Praha 13, dlaždice −12/8, −11/10, −12/9', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 46496–46751', () => {
    expect(P13C02_TILES).toEqual([[-12, 8], [-11, 10], [-12, 9]]);
    expect(P13C02_FIRST_SLOT).toBe(46496);
    expect(P13C02_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8,
      tileTriangles: 2000, binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    expect(() => sheetsFor([-10, 8])).toThrow(/nepatří oddílu p13-02/);
    expect(() => assignSlots([entry('1', [-10, 8], 1)])).toThrow(/nepatří oddílu p13-02/);
    expect(() => assignSlots(Array.from({ length: 257 }, (_, i) => entry(i, [-12, 8], 1))))
      .toThrow(/blok 256 slotů/);
  });

  it('přesně ověřuje listy IPR pro okna dlaždic včetně 100m lemu', () => {
    const expected = new Map([
      ['-12/8', [-6100, 3900, -5400, 4600]],
      ['-11/10', [-5600, 4900, -4900, 5600]],
      ['-12/9', [-6100, 4400, -5400, 5100]],
    ]);
    for (const tile of P13C02_TILES) {
      const key = tile.join('/'), bounds = tileWindow(tile);
      expect(bounds).toEqual(expected.get(key));
      expect(sheetsFor(tile)).toEqual(['59-3']);
      expect(buildingSheetSources({ tile, bounds, sheets: sheetsFor(tile) }).map(source => source.sheet))
        .toEqual(['59-3']);
    }
    expect(() => buildingSheetSources({ tile: [-12, 8], bounds: tileWindow([-12, 8]), sheets: ['59-2'] }))
      .toThrow(/chybí list IPR 59-3/);
    expect(() => buildingSheetSources({ tile: [-12, 8], bounds: tileWindow([-12, 8]), sheets: ['59-3', '59-2'] }))
      .toThrow(/mimo okno/);
  });

  it('přiřazuje sloty souvisle od začátku oddílu, nejprve podle pořadí dlaždic', () => {
    const assigned = assignSlots([
      entry('30', [-12, 9], 3), entry('10', [-12, 8], 1), entry('20', [-11, 10], 2),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([['10', 46496], ['20', 46497], ['30', 46498]]);
  });

  it('vybírá napříč oddílem podle přínosu/ceny, odděluje LOD a drží rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('1', [-12, 8], 4, 1100, 400), entry('2', [-12, 8], 3, 400, 1100),
      entry('3', [-12, 8], 2, 600, 0), entry('4', [-12, 8], 1, 0, 437),
      entry('5', [-11, 10], 0.5, 0, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['1', '2', '5']);
    expect(result.triangles.get('-12/8')).toEqual({ lod0: 1500, lod1: 1500, max: 1500, objects: 2 });
    expect(result.triangles.get('-11/10')).toEqual({ lod0: 0, lod1: 1900, max: 1900, objects: 1 });
    expect(result.blocked.get('3')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('4')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([46496, 46497, 46498]);
  });

  it('omezuje objekty po dlaždici a sloty společným blokem oddílu', () => {
    const tooManyOnTile = selectAcrossTiles(Array.from({ length: 129 }, (_, i) =>
      entry(String(i + 1), [-12, 8], 129 - i)), fits);
    expect(tooManyOnTile.selected).toHaveLength(128);
    expect(tooManyOnTile.selected.at(-1).slot).toBe(46623);
    expect([...tooManyOnTile.blocked.values()]).toContain('limit 128 objektů dlaždice -12/8');

    const acrossSection = selectAcrossTiles([
      ...Array.from({ length: 128 }, (_, i) => entry(`a${i}`, [-12, 8], 1000 - i)),
      ...Array.from({ length: 128 }, (_, i) => entry(`b${i}`, [-11, 10], 700 - i)),
      entry('last', [-12, 9], 1),
    ], fits);
    expect(acrossSection.selected).toHaveLength(256);
    expect(acrossSection.selected[0].slot).toBe(46496);
    expect(acrossSection.selected.at(-1).slot).toBe(46751);
    expect(acrossSection.blocked.get('last')).toMatch(/limit 256 slotů/);
  });

  it('ponechává kvalitativně spornou střechu na náhradní geometrii', () => {
    expect(P13C02_REJECTIONS.get(53379374)).toMatch(/ipr-gables\.test\.ts.*stěna IPR leží vně fasády/);
  });

  it('hlídá BIN, fragmenty a gzip oddílu', () => {
    const bin = selectAcrossTiles([entry('bin', [-12, 8], 1)], () => ({
      tiles: new Map([['t_-12_8.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [-12, 8], 1)], () => ({
      tiles: new Map([['t_-12_8.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [-12, 8], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);
  });
});
