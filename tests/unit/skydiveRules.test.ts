import { expect, it } from 'vitest';
import { letnaJump } from '../../src/sports/skydiveRules';

it('Letná je herní výzva a tandem odemyká sólo jen ve Sportech a výzvách', () => {
  for (const mode of ['real-life', 'multiplayer', 'mmo', 'god', 'simulation', 'hero', 'tour', 'flood'] as const) {
    expect(letnaJump(mode, false), mode).toBeNull();
    expect(letnaJump(mode, true), mode).toBeNull();
  }
  expect(letnaJump('sports', false)).toBe('tandem');
  expect(letnaJump('sports', true)).toBe('solo');
});
