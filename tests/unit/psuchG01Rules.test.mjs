import { describe, expect, it } from 'vitest';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, G01_FIRST_SLOT, G01_LIMITS, G01_TILES, LOD1_MARGIN,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/psuch-g01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: Number(key) || key, benefitPerCost, areaM2: benefitPerCost, lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('G01 · Praha-Suchdol, oddíl psuch-01', () => {
  it('omezuje výběr na přidělené dlaždice a souvislý blok 41376–41631', () => {
    expect(G01_TILES).toEqual([[-6, -10], [-7, -10], [-6, -11], [-8, -10]]);
    expect(G01_FIRST_SLOT).toBe(41376);
    expect(G01_LIMITS).toEqual({ slots: 256, tileObjects: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const wrong = entry('wrong', [-5, -10], 1);
    expect(() => assignSlots([wrong])).toThrow(/nepatří oddílu psuch-01/);
  });

  it('přesně ověřuje okna a listy IPR včetně stometrového lemu', () => {
    const cases = [
      { tile: [-6, -10], bounds: [-3100, -5100, -2400, -4400], sheets: ['27-8', '27-9', '28-8', '28-9'] },
      { tile: [-7, -10], bounds: [-3600, -5100, -2900, -4400], sheets: ['27-8', '27-9', '28-8', '28-9'] },
      { tile: [-6, -11], bounds: [-3100, -5600, -2400, -4900], sheets: ['27-8', '28-8'] },
      { tile: [-8, -10], bounds: [-4100, -5100, -3400, -4400], sheets: ['28-8', '28-9'] },
    ];
    for (const { tile, bounds, sheets } of cases) {
      expect(tileWindow(tile)).toEqual(bounds);
      expect(sheetsFor(tile)).toEqual(sheets);
      expect(buildingSheetSources({ tile, bounds, sheets }).map(source => source.sheet)).toEqual(sheets);
    }
    expect(() => sheetsFor([-5, -10])).toThrow(/nepatří oddílu psuch-01/);
  });

  it('přiděluje sloty souvisle podle společného pořadí přínosu/ceny', () => {
    const rows = assignSlots([entry('100', [-6, -10], 2), entry('200', [-8, -10], 1)]);
    expect(rows.map(row => [row.key, row.slot])).toEqual([['100', 41376], ['200', 41377]]);
  });

  it('vede samostatné rozpočty LOD0/LOD1 pro každou dlaždici a rezervu 64 tris', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('a', [-6, -10], 4, 1100, 400), entry('b', [-6, -10], 3, 400, 1100),
      entry('c', [-6, -10], 2, 600, 0), entry('d', [-6, -10], 1, 0, 437),
      entry('e', [-7, -10], 0.5, 1100, 1100),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['a', 'b', 'e']);
    expect(result.triangles.get('-6/-10')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('-7/-10')).toEqual({ lod0: 1100, lod1: 1100, max: 1100 });
    expect(result.blocked.get('c')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('d')).toMatch(/rezerva LOD1 64, strop 1936/);
    expect(result.selected.map(row => row.slot)).toEqual([41376, 41377, 41378]);
  });

  it('hlídá BIN, fragmenty, oddíl a společný limit 128 objektů', () => {
    const tile = [-6, -10];
    const bin = selectAcrossTiles([entry('bin', tile, 1)], () => ({
      tiles: new Map([['t_-6_-10.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', tile, 1)], () => ({
      tiles: new Map([['t_-6_-10.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', tile, 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const many = Array.from({ length: 130 }, (_, index) => entry(String(index + 1), tile, 130 - index));
    const full = selectAcrossTiles(many, fits);
    expect(full.selected).toHaveLength(128);
    expect(full.selected[0].slot).toBe(41376);
    expect(full.selected.at(-1).slot).toBe(41503);
    expect(full.blocked.size).toBe(2);

    const acrossSection = selectAcrossTiles([
      ...Array.from({ length: 130 }, (_, index) => entry(`a${index}`, [-6, -10], 300 - index)),
      ...Array.from({ length: 130 }, (_, index) => entry(`b${index}`, [-7, -10], 170 - index)),
    ], fits);
    expect(acrossSection.selected).toHaveLength(256);
    expect(acrossSection.selected.at(-1).slot).toBe(41631);
    expect(acrossSection.blocked.size).toBe(4);
  });
});
