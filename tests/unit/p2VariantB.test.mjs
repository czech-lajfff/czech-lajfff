import { describe, expect, it } from 'vitest';
import { entryLevels, keepReleased, levelEstimate, levelSums, levelsFit, LOD1_MARGIN, nextSlots, trimToLimit } from '../../tools/ipr-3d/p2-variant-b.mjs';

const entry = (key, near, far, rank = key) => ({ key, osmId: key, iprId: 100 + key, nearTriangles: near, farTriangles: far, rank });

describe('varianta B: mez po úrovních detailu', () => {
  it('sčítá LOD0 a LOD1 zvlášť a odhad je větší z obou součtů', () => {
    const sums = levelSums([entry(1, 900, 1000), entry(2, 900, 1100), entry(3, 150, -50)]);
    expect(sums).toEqual({ near: 1950, far: 2050 });
    expect(levelEstimate(sums)).toBe(2050);
  });

  it('starší záznam bez rozdělení počítá celý odhad jako LOD0', () => {
    expect(entryLevels({ cameraTriangles: 120 })).toEqual({ near: 120, far: 0 });
  });

  it('vydaná dávka si ponechá sloty a pořadí, chybějící budova je chyba', () => {
    const eligible = [entry(1, 1, 1), entry(2, 1, 1)];
    const match = (candidate, building) => candidate.osmId === building.id && candidate.iprId === building.iprId;
    const kept = keepReleased([{ slot: 7, id: 2, iprId: 102 }, { slot: 8, id: 1, iprId: 101 }], eligible, match);
    expect(kept.map(e => [e.key, e.slot, e.kept])).toEqual([[2, 7, true], [1, 8, true]]);
    expect(() => keepReleased([{ slot: 9, id: 3, iprId: 103 }], eligible, match)).toThrow(/OSM 3/);
  });

  it('nové sloty navazují za nejvyšším použitým a nepřetečou blok', () => {
    expect(nextSlots(6152, [6152, 6177, 6207, 6180], 3)).toEqual([6208, 6209, 6210]);
    expect(nextSlots(6024, [], 2)).toEqual([6024, 6025]);
    expect(() => nextSlots(6024, [6024 + 126], 2)).toThrow(/plný/);
  });

  it('ořez bere střechy od nejnižšího přínosu a přeskočí ty, které úroveň nad mezí nesnižují', () => {
    const entries = [entry(1, 500, 800, 1), entry(2, 500, 900, 2), entry(3, 500, -20, 3), entry(4, 300, 400, 4)];
    const { before, after, removed, fits } = trimToLimit(entries);
    expect(before.far).toBe(2080);
    expect(removed.map(e => e.key)).toEqual([4]);
    expect(after).toEqual({ near: 1500, far: 1680 });
    expect(fits).toBe(true);
    expect(trimToLimit([entry(1, 100, 100)]).removed).toEqual([]);
  });

  it('LOD1 má rezervu na sloučení bloku, LOD0 ne', () => {
    expect(levelsFit({ near: 2000, far: 2000 - LOD1_MARGIN })).toBe(true);
    expect(levelsFit({ near: 2000, far: 2001 - LOD1_MARGIN })).toBe(false);
    expect(levelsFit({ near: 2001, far: 0 })).toBe(false);
  });
});
