// Skrytí stránky během načítání nesmí zahodit značku přímého návratu na telefonu.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';

const KEY = 'prague-life-mobile-return';

function hide(started: boolean): boolean {
  const store = new Map([[KEY, 'hidden:x']]);
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
  const game = Object.create(Game.prototype) as Game;
  // před startem save() vrací false, stejně jako po neúspěšném zápisu
  Object.assign(game, { crashed: false, touch: {}, heroTrial: false, temporaryNote: null, started, save: () => false });
  game['saveOnHide']();
  return store.has(KEY);
}

afterEach(() => vi.unstubAllGlobals());

describe('skrytí stránky na telefonu', () => {
  it('během načítání značku nechá', () => expect(hide(false)).toBe(true));
  it('po startu s neuloženým postupem ji zahodí', () => expect(hide(true)).toBe(false));
});
