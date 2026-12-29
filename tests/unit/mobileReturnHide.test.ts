// Skrytí stránky během načítání nesmí zahodit značku přímého návratu na telefonu.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Phone } from '../../src/ui/Phone';
import type { PauseMenu } from '../../src/ui/Menus';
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

// Obě kontroly ukládání používají stejný načtený prototyp Game.
describe('aplikace skupiny a dočasná relace', () => {
  it('dočasná relace neuloží, nesmaže a neohlásí uložení', async () => {
    const notes: string[] = [], game = Object.create(Game.prototype) as InstanceType<typeof Game>;
    Object.assign(game, { heroTrial: false, temporaryNote: null, phone: {} as Phone, pauseMenu: {} as PauseMenu, hud: { notify: (s: string) => notes.push(s) }, started: true });
    const write = vi.fn(() => true);
    Object.assign(game, { writeSave: write });
    game.makeTemporary(() => 'neukládá se');
    expect([game.phone.transientSession, game.pauseMenu.transientSession, game.pauseMenu.transientNote()]).toEqual([true, true, 'neukládá se']);
    expect(game.save(true)).toBe(true);
    const own = game as unknown as { saveManual(): void; deleteSave(): void; autoSaveOff?: boolean };
    own.saveManual();
    own.deleteSave();
    expect(own.autoSaveOff).toBeUndefined();
    expect(notes).toEqual(['neukládá se']);
    const screen = await import('../../src/ui/CrashScreen');
    const show = vi.spyOn(screen, 'showCrash').mockReturnValue(vi.fn());
    try {
      Object.assign(game, {
        telemetry: { frames: { stats: vi.fn() } }, renderer: { setAnimationLoop: vi.fn() },
        audio: { stopEngine: vi.fn(), stopSirens: vi.fn(), stopIncidentSounds: vi.fn() }, input: { unlock: vi.fn() }, reveal: vi.fn(), // reveal() sahá na document, ten v Node není
      });
      game['crash']('gpu');
      // neúplná simulace hlášení nesestaví, obrazovka pádu se s prostým odkazem ukáže i tak
      expect(show).toHaveBeenCalledWith('gpu', null, expect.any(Function), expect.objectContaining({ github: { url: expect.stringContaining('/issues/new'), filled: false } }), null);
    } finally { show.mockRestore(); }
    expect(write).not.toHaveBeenCalled();
  }, 60_000);
});
