// Mosty nad vodou (#43): deska aspoň 6,5 m nad hladinou, k volnému konci na souši klesá nájezdem až na úroveň ulice
// (dřív končily mosty 2–3 m nad nábřežím a chodec sešel pod most do řeky, Karlův most u Staroměstské věže).
import { describe, it, expect } from 'vitest';
import { chainLines, deckHeights, insertAlong, mergePortalMaskCuts, RAMP_SLOPE } from '../../src/world/Bridges';

describe('deckHeights', () => {
  const cum = [0, 20, 100, 180, 200];
  const hs = [4, -3, -3, -3, 4.5];
  const land = [true, false, false, false, true];
  it('bez volných konců drží desku 6,5 m nad hladinou po celé délce (jako dřív)', () => {
    expect(deckHeights(cum, hs, land, 0, [null, null])).toEqual([6.5, 6.5, 6.5, 6.5, 6.5]);
  });
  it('slepá deska bez břehu bere výšku z hladiny svého úseku, nikoli z nuly', () => {
    const h = deckHeights([0, 20], [-12, -12], [false, false], -9.45, [null, null]);
    expect(h[0]).toBeCloseTo(-2.95);
    expect(h[1]).toBeCloseTo(-2.95);
  });
  it('uses a floating landing as the deck height at an unsupported water endpoint', () => {
    const heights = deckHeights([0, 10], [-5, -5], [false, false], -4.4, [null, -3.3], 1.1);
    expect(heights[0]).toBeCloseTo(-3.3);
    expect(heights[1]).toBeCloseTo(-3.3);
  });
  it('volné konce: deska začíná na úrovni ulice a stoupá nejvýš o RAMP_SLOPE', () => {
    const h = deckHeights(cum, hs, land, 0, [4, 4.5]);
    expect(h[0]).toBe(4);
    expect(h[4]).toBe(4.5);
    expect(h[1]).toBeCloseTo(4 + 20 * RAMP_SLOPE, 6);
    expect(h[2]).toBe(6.5);
    for (let i = 1; i < h.length; i++) expect(Math.abs(h[i] - h[i - 1]) / (cum[i] - cum[i - 1])).toBeLessThanOrEqual(RAMP_SLOPE + 1e-9);
  });
  it('úroveň ulice za koncem vyšší než zahloubený břeh v koncovém vrcholu (Staroměstská věž: 1,2 m × 4 m)', () => {
    const h = deckHeights([0, 1, 85], [1.2, -0.9, -3], [true, false, false], 0.05, [4, null]);
    expect(h[0]).toBe(4);
    expect(h[2]).toBeCloseTo(6.55, 6);
  });
  it('most nad souší (bez vody) zůstane nad terénem a ulice se nepoužije', () => {
    expect(deckHeights([0, 50], [10, 12], [true, true], -Infinity, [null, null])).toEqual([10.3, 12.3]);
  });
});

describe('insertAlong', () => {
  it('vloží vrcholy ve vzdálenostech po ose, mimo konce a blízké vrcholy', () => {
    const p = [0, 0, 100, 0, 100, 50];
    const cum = [0, 100, 150];
    expect(insertAlong(p, cum, [18.5, 130, 0.5, 99.5, 149.6])).toEqual([0, 0, 18.5, 0, 100, 0, 100, 30, 100, 50]);
  });
});

describe('chainLines (Karlův most z více úseků OSM)', () => {
  it('spojí úseky v libovolném pořadí a směru do jedné osy se společnými vrcholy jednou', () => {
    const a = { p: [0, 0, 10, 0], heights: [1, 2] };
    const b = { p: [20, 0, 10, 0], heights: [4, 2] }; // obrácený
    const c = { p: [-10, 0, 0, 0], heights: [0, 1] }; // před začátkem
    const out = chainLines([a, b, c])!;
    expect(out.p).toEqual([-10, 0, 0, 0, 10, 0, 20, 0]);
    expect(out.heights).toEqual([0, 1, 2, 4]);
  });

  it('nenavazující úsek vynechá, prázdný seznam = null', () => {
    expect(chainLines([{ p: [0, 0, 10, 0], heights: [0, 0] }, { p: [50, 50, 60, 50], heights: [0, 0] }])!.p).toEqual([0, 0, 10, 0]);
    expect(chainLines([])).toBeNull();
  });
});

describe('ořez mostních dílů u portálu', () => {
  it('sloučí souvislé úseky jedné otevřené rampy a zachová největší poloměr', () => {
    expect(mergePortalMaskCuts([
      [0, 0, 4, 0, 7.65],
      [4, 0, 8, 1, 6.75],
      [20, 0, 24, 0, 7],
    ])).toEqual([
      [0, 0, 8, 1, 7.65],
      [20, 0, 24, 0, 7],
    ]);
  });
});
