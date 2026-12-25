// Chodci na náměstích (#213, src/city/pedLogic.ts): váha procházek podle plochy, ne podle délky jako u ulice.
import { describe, it, expect } from 'vitest';
import { polyArea, squareWeight, squareLoops, SQUARE_M2 } from '../../src/city/pedLogic';

describe('chodci na náměstích', () => {
  it('plocha mnohoúhelníku nezávisí na směru obíhání', () => {
    const sq = [0, 0, 100, 0, 100, 50, 0, 50];
    expect(polyArea(sq)).toBe(5000);
    expect(polyArea([0, 0, 0, 50, 100, 50, 100, 0])).toBe(5000);
  });

  it('velké náměstí váží víc než ulice s nejvyšší vahou (3)', () => {
    // Staroměstské náměstí má kolem 9 000 m² pěší plochy
    expect(squareWeight('square', 9000, true)).toBeGreaterThan(30);
    expect(squareWeight('square', SQUARE_M2, false)).toBe(1);
    // v historickém jádru hustěji
    expect(squareWeight('square', 3000, true)).toBeGreaterThan(squareWeight('square', 3000, false));
  });

  it('hranice náměstí s vozovkami a parky váží méně než pěší plocha a váha má strop', () => {
    expect(squareWeight('plaza', 6000, false)).toBeLessThan(squareWeight('square', 6000, false));
    expect(squareWeight('square', 1e6, true)).toBe(60);
  });

  it('na velkém náměstí víc okruhů procházek', () => {
    expect(squareLoops(500)).toBe(2);
    expect(squareLoops(10000)).toBe(4);
    expect(squareLoops(1e6)).toBe(8);
  });
});
