import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildingSheetSources, releasedBeforeNorthSheets } from '../../tools/ipr-3d/building-sheets.mjs';
import {
  appendRows, P1_LOD1_MARGIN, P1_SHEETS, P1_TILES, p1Levels, p1LevelsFit, p1Slot, selectAdditions,
} from '../../tools/ipr-3d/p1-doplneni-rules.mjs';

const entry = (tileKey, near, far, id) => ({ tileKey, nearTriangles: near, farTriangles: far, id });

describe('doplnění P1 z listu 57‑0', () => {
  it('sloty 16000–16383 po 128 na dlaždici', () => {
    expect(P1_TILES.map(t => t.slotStart)).toEqual([16000, 16128, 16256]);
    expect(p1Slot([-4, -2], 0)).toBe(16000);
    expect(p1Slot([-2, -2], 127)).toBe(16383);
    expect(() => p1Slot([-2, -2], 128)).toThrow();
    expect(() => p1Slot([-1, -2], 0)).toThrow();
  });

  it('okno dlaždic vyžaduje 57‑0 i 57‑1 a vydaná dávka vypadne z výjimky', () => {
    for (const { tile, bounds } of P1_TILES) {
      expect(buildingSheetSources({ tile, bounds, sheets: [...P1_SHEETS] }).map(s => s.sheet)).toEqual(['57-0', '57-1']);
      // Doplněná dávka uvádí oba listy a výjimka pro vydaný výběr 57‑1 už pro ni neplatí.
      expect(releasedBeforeNorthSheets.some(r => r.tile.join() === tile.join())).toBe(false);
      expect(() => buildingSheetSources({ tile, bounds, sheets: ['57-1'] })).toThrow(/chybí list IPR 57-0/);
      expect(() => buildingSheetSources({ tile, bounds, sheets: ['57-0'] })).toThrow(/57-1/);
      const batch = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/t_${tile.join('_')}.json`, import.meta.url), 'utf8'));
      expect([...batch.sheets].sort()).toEqual(['57-0', '57-1']);
      expect(batch.bounds).toEqual(bounds);
    }
  });

  it('vydaná dávka zůstává prefixem a nové sloty jdou za ni', () => {
    const released = [{ slot: 896, id: 1, iprId: 11 }, { slot: 4873, id: 2, iprId: 12 }];
    const rows = appendRows(released, [{ id: 3, iprId: 13 }, { id: 4, iprId: 14 }], [-3, -2]);
    expect(rows).toEqual([...released, { slot: 16128, id: 3, iprId: 13 }, { slot: 16129, id: 4, iprId: 14 }]);
    expect(() => appendRows([{ slot: 16128, id: 1, iprId: 1 }], [], [-3, -2])).toThrow();
    expect(() => appendRows(Array.from({ length: 128 }, (_, i) => ({ slot: i + 1, id: i + 1, iprId: i + 1 })),
      [{ id: 999, iprId: 999 }], [-3, -2])).toThrow(/128/);
  });

  it('mez varianty B počítá změřený základ a rezervu LOD1 64', () => {
    expect(P1_LOD1_MARGIN).toBe(64);
    expect(p1Levels({ near: 500, far: 900 }, [entry('k', 100, 200), entry('k', 50, 30)])).toEqual({ near: 650, far: 1130 });
    expect(p1LevelsFit({ near: 2000, far: 1936 })).toBe(true);
    expect(p1LevelsFit({ near: 2000, far: 1937 })).toBe(false);
    expect(p1LevelsFit({ near: 2001, far: 0 })).toBe(false);
  });

  it('výběr hlídá mez každé dlaždice i společný oddíl', () => {
    const tiles = new Map([
      ['a', { base: { near: 1800, far: 1700 }, releasedCount: 10, binBudget: 1000 }],
      ['b', { base: { near: 0, far: 0 }, releasedCount: 0, binBudget: 1000 }],
    ]);
    const ranked = [entry('a', 150, 100, 1), entry('a', 100, 300, 2), entry('b', 10, 10, 3), entry('b', 10, 10, 4)];
    const size = (key, list) => ({ binGzip: 100 * list.length, rowsGzip: 10 * list.length });
    const { selected, blocked, partUsed } = selectAdditions({ ranked, tiles, size, partBudget: 250 });
    expect(selected.get('a').map(e => e.id)).toEqual([1]);
    expect(blocked.get(ranked[1])).toMatch(/ΔLOD1 2100/);
    // Oddíl: a 110 B, b 110 B, třetí doplněk by přesáhl 250 B.
    expect(selected.get('b').map(e => e.id)).toEqual([3]);
    expect(blocked.get(ranked[3])).toMatch(/oddílu/);
    expect(partUsed).toBe(220);
  });

  it('vydané sloty zůstaly prefixem a doplněk jde souvisle od začátku bloku', () => {
    const released = {
      '-4,-2': [2048, 2049, 2050, 4664, 4697, 4698, 4855],
      '-3,-2': [...Array.from({ length: 15 }, (_, i) => 896 + i), 4689, 4821, 4871, 4872, 4873],
      '-2,-2': [...Array.from({ length: 17 }, (_, i) => 1024 + i), 4643, 4644],
    };
    for (const { tile, slotStart } of P1_TILES) {
      const batch = JSON.parse(readFileSync(new URL(`../../tools/ipr-3d/batches/t_${tile.join('_')}.json`, import.meta.url), 'utf8'));
      const slots = batch.buildings.map(row => row.slot), prefix = released[tile.join()];
      expect(slots.slice(0, prefix.length)).toEqual(prefix);
      const added = slots.slice(prefix.length);
      expect(added).toEqual(added.map((_, i) => slotStart + i));
      expect(slots.length).toBeLessThanOrEqual(128);
    }
  });
});
