import { describe, expect, it } from 'vitest';
import { highDeck } from '../../src/world/highDecks';

const axis = [1668.5, 66.3, 1697, 52.9];
// Deska 27,9; ulice 16, na východě terén stoupá k desce, na západě zůstane pod ní.
const terrain = {
  waterLevelAsl: 185.1,
  heightAt: (x: number) => x > 1697 ? Math.min(30, 19 + (x - 1697) * .25) : x < 1668.5 ? Math.min(26, 18 + (1668.5 - x) * .4) : 16,
};

describe('vysoké mosty', () => {
  const deck = highDeck(172856036, axis, 1.55, terrain)!;

  it('drží výšku z DMP nad přemosťovanou ulicí', () => {
    expect(deck.heightAt(1681.4, 60.2)).toBeCloseTo(27.9, 5);
  });

  it('nájezdy končí na terénu bez schodu a nejvýš s 10% sklonem', () => {
    for (const pieces of deck.approaches) {
      const end = pieces.at(-1)!;
      expect(end.hb - terrain.heightAt(end.bx)).toBeCloseTo(.02, 5);
      let previous = 27.9;
      for (const piece of pieces) {
        expect(piece.ha).toBeCloseTo(previous, 5);
        expect(Math.abs(piece.hb - piece.ha)).toBeLessThanOrEqual(.1 * Math.hypot(piece.bx - piece.ax, piece.bz - piece.az) + .03);
        previous = piece.hb;
      }
    }
  });

  it('schody vedou z hrany desky až na terén', () => {
    const stair = deck.stairs[0];
    expect(stair.ha).toBeCloseTo(deck.heightAt(1654.5, 72.3), 5);
    expect(stair.hb - terrain.heightAt(stair.bx)).toBeCloseTo(.05, 5);
    expect(stair.ha).toBeGreaterThan(stair.hb);
  });

  it('ostatní mosty nemění', () => {
    expect(highDeck(1, axis, 1.55, terrain)).toBeNull();
  });
});
