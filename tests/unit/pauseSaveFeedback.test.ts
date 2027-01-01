import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../../src/i18n';
import { Game } from '../../src/core/Game';
import { PauseMenu, type PauseSaveResult } from '../../src/ui/Menus';

vi.mock('../../src/save/saveGuard', () => ({ checkSlot: () => ({ problem: null }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  setLanguage('cs');
});

function makePause(save: () => PauseSaveResult) {
  const status = { textContent: '', isConnected: true, toggleAttribute: vi.fn() };
  const button = { dataset: { act: 'save' }, onclick: () => {} };
  const frames = new Map<number, () => void>();
  let html = '', lastFrame = 0;
  const panel = {
    get innerHTML() { return html; },
    set innerHTML(value: string) { html = value; status.textContent = ''; },
    classList: { remove: vi.fn(), add: vi.fn(), toggle: vi.fn(), contains: () => false },
    querySelectorAll: (selector: string) => selector === '[data-act]' ? [button] : [],
    querySelector: (selector: string) => selector === '.pause-save-status' ? status : null,
  };
  vi.stubGlobal('document', {
    getElementById: () => panel, addEventListener: vi.fn(), documentElement: {}, querySelectorAll: () => [],
    removeEventListener: vi.fn(),
    body: { classList: { contains: () => false } },
  });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.set(++lastFrame, fn); return lastFrame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const paint = () => {
    const queued = [...frames.values()];
    frames.clear();
    for (const fn of queued) fn();
  };
  const noop = () => {};
  const menu = new PauseMenu({
    title: noop, photo: noop, canPhoto: () => false, resume: noop, settings: noop,
    perf: noop, look: noop, save, help: noop, report: noop,
  });
  menu.show();
  return { menu, status, panel, click: button.onclick, paint };
}

it.each(['cs', 'en'] as const)('pauza po uložení oznámí výsledek u tlačítka (%s)', (lang) => {
  setLanguage(lang);
  const save = vi.fn().mockReturnValueOnce('ui.saved').mockReturnValueOnce('ui.saveFailed');
  const { status, panel, click, paint } = makePause(save);
  click(); paint(); paint();
  expect(status.textContent).toBe(t('ui.saved'));
  expect(status.toggleAttribute).toHaveBeenLastCalledWith('data-failed', false);
  expect(panel.innerHTML).toMatch(/data-act="save"[^>]*>.*?<\/button>\s*<p class="pause-save-status" role="status"/s);
  click(); paint(); paint();
  expect(status.textContent).toBe(t('ui.saveFailed'));
  expect(status.toggleAttribute).toHaveBeenLastCalledWith('data-failed', true);
  expect(save).toHaveBeenCalledTimes(2);
});

it('výsledek se přeloží po změně jazyka z nastavení a při opětovné pauze je prázdný', () => {
  const save = vi.fn(() => 'ui.saved' as const);
  const { menu, status, click, paint } = makePause(save);
  click(); paint(); paint();
  expect(status.textContent).toBe('Postup uložen.');

  menu.setVisible(false);
  setLanguage('en');
  menu.refresh();
  menu.setVisible(true);
  expect(status.textContent).toBe('Progress saved.');
  expect(save).toHaveBeenCalledTimes(1);

  menu.hide();
  menu.show();
  expect(status.textContent).toBe('');
});

it('stejný výsledek v novém uložení na jeden snímek uvolní živou oblast', () => {
  const { status, click, paint } = makePause(() => 'ui.saved');
  click(); paint(); paint();
  expect(status.textContent).toBe('Postup uložen.');

  click(); paint();
  expect(status.textContent).toBe('');
  paint();
  expect(status.textContent).toBe('Postup uložen.');
});

it('potvrzení v pauze si zapamatuje čas zápisu a přeloží ho při změně jazyka', () => {
  const format = vi.fn().mockReturnValueOnce('23:14').mockReturnValue('23:15');
  const game = Object.assign(Object.create(Game.prototype), {
    heroTrial: false, temporaryNote: null,
    time: { format },
    save: vi.fn(() => true),
  }) as { saveManual(showHud: boolean): PauseSaveResult };
  const result = game.saveManual(false);
  expect(result).toBeTypeOf('function');
  if (typeof result !== 'function') return;
  expect(result()).toBe('Uloženo v 23:14.');
  setLanguage('en');
  expect(result()).toBe('Saved at 23:14.');
  expect(format).toHaveBeenCalledTimes(1);
});
