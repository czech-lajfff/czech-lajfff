import { describe, expect, it } from 'vitest';
import { isP2N01Tile, P2_N01_TILES } from '../../tools/ipr-3d/p2-n01-scope.mjs';

describe('N01 · Praha 2 · dlaždice x=1, z=3 (oddíl p2-01)', () => {
  it('přiřadí jen dlaždici 1/3', () => {
    expect(P2_N01_TILES).toEqual([[1, 3]]);
    expect(isP2N01Tile(1, 3)).toBe(true);
    for (const [x, z] of [[0, 3], [1, 2], [2, 3], [1, 4], [-1, 3]]) {
      expect(isP2N01Tile(x, z)).toBe(false);
    }
  });

  it('odmítne necelá, textová a chybějící čísla dlaždic', () => {
    expect(isP2N01Tile(1.5, 3)).toBe(false);
    expect(isP2N01Tile('1', 3)).toBe(false);
    expect(isP2N01Tile(1, Number.NaN)).toBe(false);
    expect(isP2N01Tile(1)).toBe(false);
    expect(isP2N01Tile(1, null)).toBe(false);
  });
});
