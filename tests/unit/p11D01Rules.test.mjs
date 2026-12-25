import { describe, expect, it } from 'vitest';
import bbox from '../../tools/ipr-3d/bbox-streams.json';
import { buildingSheetSources } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  assignSlots, LOD1_MARGIN, P11_D01_FIRST_SLOT, P11_D01_LIMITS, P11_D01_TILES,
  selectAcrossTiles, sheetsFor, tileWindow,
} from '../../tools/ipr-3d/p11-d01-rules.mjs';

const entry = (key, tile, benefitPerCost, lod0Triangles = 0, lod1Triangles = 0) => ({
  key, tile, osmId: key, benefitPerCost, areaM2: benefitPerCost,
  lod0Triangles, lod1Triangles,
});
const fits = () => ({ tiles: new Map(), partGzip: 0 });

describe('D01 · Praha 11, čtyři dlaždice', () => {
  it('používá jen přidělené dlaždice, proud a souvislý blok 45472–45727', () => {
    expect(P11_D01_TILES).toEqual([[6, 11], [8, 11], [10, 10], [9, 11]]);
    expect(P11_D01_FIRST_SLOT).toBe(45472);
    expect(P11_D01_LIMITS).toEqual({ slots: 256, objectsPerTile: 128, fragments: 8, tileTriangles: 2000,
      binGzip: 16 * 1024, partGzip: 48 * 1024, drawCalls: 0 });
    const stream = bbox.streams.find(row => row.stream === 'D01');
    expect(stream).toMatchObject({ section: 'p11-01', districtCode: 547034, slots: [45472, 45727], tiles: P11_D01_TILES });
    expect(() => assignSlots([entry('wrong', [7, 11], 1)])).toThrow(/nepatří oddílu p11-01/);
  });

  it('používá přesné listy zdrojů pro celé okno včetně stometrového lemu', () => {
    const expected = new Map([
      ['6/11', ['55-4', '56-4']], ['8/11', ['55-4']],
      ['10/10', ['55-4']], ['9/11', ['55-4']],
    ]);
    expect(tileWindow([6, 11])).toEqual([2900, 5400, 3600, 6100]);
    expect(tileWindow([8, 11])).toEqual([3900, 5400, 4600, 6100]);
    for (const tile of P11_D01_TILES) {
      const label = `${tile[0]}/${tile[1]}`;
      expect(sheetsFor(tile)).toEqual(expected.get(label));
      expect(buildingSheetSources({ tile, bounds: tileWindow(tile), sheets: sheetsFor(tile) })
        .map(source => source.sheet)).toEqual(expected.get(label));
    }
    expect(() => sheetsFor([7, 11])).toThrow(/nepatří oddílu p11-01/);
  });

  it('přiřazuje sloty souvisle podle dlaždic oddílu a pořadí výběru', () => {
    const assigned = assignSlots([
      entry('b', [8, 11], 3), entry('c', [6, 11], 2), entry('d', [9, 11], 1),
    ]);
    expect(assigned.map(row => [row.key, row.slot])).toEqual([
      ['c', 45472], ['b', 45473], ['d', 45474],
    ]);
  });

  it('hlídá ΔLOD0 a ΔLOD1 samostatně pro každou dlaždici a rezervuje 64 tris pro LOD1', () => {
    expect(LOD1_MARGIN).toBe(64);
    const result = selectAcrossTiles([
      entry('near-a', [6, 11], 5, 1100, 400), entry('far-a', [6, 11], 4, 400, 1100),
      entry('over-near', [6, 11], 1, 600, 0), entry('over-far', [6, 11], 0.5, 0, 437),
      entry('other-tile', [8, 11], 2, 1900, 1900),
    ], fits);
    expect(result.selected.map(row => row.key)).toEqual(['near-a', 'far-a', 'other-tile']);
    expect(result.triangles.get('6/11')).toEqual({ lod0: 1500, lod1: 1500, max: 1500 });
    expect(result.triangles.get('8/11')).toEqual({ lod0: 1900, lod1: 1900, max: 1900 });
    expect(result.blocked.get('over-near')).toMatch(/ΔLOD0 2100/);
    expect(result.blocked.get('over-far')).toMatch(/rezerva LOD1 64, strop 1936/);
  });

  it('hlídá velikost BIN, fragmenty, oddíl, 128 objektů na dlaždici a 256 slotů bloku', () => {
    const bin = selectAcrossTiles([entry('bin', [6, 11], 1)], () => ({
      tiles: new Map([['t_6_11.bin', { binGzip: 16 * 1024 + 1, fragments: 0 }]]), partGzip: 0,
    }));
    expect(bin.selected).toHaveLength(0);
    expect(bin.blocked.get('bin')).toMatch(/limit BIN/);

    const fragments = selectAcrossTiles([entry('fragment', [8, 11], 1)], () => ({
      tiles: new Map([['t_8_11.bin', { binGzip: 10, fragments: 9 }]]), partGzip: 0,
    }));
    expect(fragments.selected).toHaveLength(0);
    expect(fragments.blocked.get('fragment')).toMatch(/limit 8 fragmentů/);

    const part = selectAcrossTiles([entry('part', [10, 10], 1)], () => ({ tiles: new Map(), partGzip: 48 * 1024 + 1 }));
    expect(part.selected).toHaveLength(0);
    expect(part.blocked.get('part')).toMatch(/limit oddílu 48 KiB/);

    const tileFull = selectAcrossTiles(Array.from({ length: 130 }, (_, i) => entry(i + 1, [6, 11], 130 - i)), fits);
    expect(tileFull.selected).toHaveLength(128);
    expect(tileFull.selected.at(-1).slot).toBe(45599);
    expect(tileFull.blocked.size).toBe(2);
    expect([...tileFull.blocked.values()].every(reason => /128 objektů dlaždice/.test(reason))).toBe(true);

    const blockFull = selectAcrossTiles(Array.from({ length: 260 }, (_, i) =>
      entry(i + 1, P11_D01_TILES[Math.floor(i / 65)], 260 - i)), fits);
    expect(blockFull.selected).toHaveLength(256);
    expect(blockFull.selected.every(row => row.slot >= 45472 && row.slot <= 45727)).toBe(true);
    expect(blockFull.blocked.size).toBe(4);
    expect([...blockFull.blocked.values()].every(reason => /256 slotů bloku/.test(reason))).toBe(true);
  });
});
