import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage, t } from '../../src/i18n';
import { Game } from '../../src/core/Game';
import { PauseMenu, savedAge, type PauseSaveResult } from '../../src/ui/Menus';

vi.mock('../../src/save/saveGuard', () => ({
  checkSlot: () => ({ problem: null }), clearSave: () => true, writeSlot: () => true, loadSlot: () => null,
}));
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
  vi.useFakeTimers({ now: new Date('2026-12-31T22:14:00.000Z') }); // 23:14 v Praze
  try {
    const game = Object.assign(Object.create(Game.prototype), {
      heroTrial: false, temporaryNote: null,
      save: vi.fn(() => true),
    }) as { saveManual(showHud: boolean): PauseSaveResult };
    const result = game.saveManual(false);
    expect(result).toBeTypeOf('function');
    if (typeof result !== 'function') return;
    vi.advanceTimersByTime(60_000); // hláška drží čas zápisu, ne čas čtení
    expect(result()).toBe('Uloženo v 23:14.');
    setLanguage('en');
    expect(result()).toBe('Saved at 23:14.');
  } finally { vi.useRealTimers(); }
});

it.each([
  [null, 'Zatím neuloženo'],
  [0, 'Uloženo před chvílí'],
  [-59_000, 'Uloženo před chvílí'],
  [-5 * 60_000, 'Uloženo před 5 min'],
  [-130 * 60_000, 'Uloženo před 2 h'],
] as const)('stáří posledního uložení %s', (offset, text) => {
  const now = 1_000_000_000;
  expect(savedAge(offset === null ? null : now + offset, now)).toBe(text);
});

it('vedlejší položky jsou pod „Více“ a hlavní seznam zůstává krátký', () => {
  const { panel } = makePause(() => 'ui.saved');
  const html = panel.innerHTML;
  const more = html.slice(html.indexOf('class="pause-more"'), html.indexOf('data-act="title"'));
  for (const act of ['look', 'perf', 'privacy', 'report']) expect(more).toContain(`data-act="${act}"`);
  for (const act of ['resume', 'settings', 'help']) expect(more).not.toContain(`data-act="${act}"`);
  expect(html).toMatch(/data-act="more" aria-expanded="false"/);
  expect(html).toMatch(/class="pause-more" id="pause-more" hidden/);
});

it('pauza neuvádí stáří smazaného uložení', async () => {
  const { writeSave, lastSavedAt, clearSave } = await import('../../src/save/Save');
  expect(writeSave({} as Parameters<typeof writeSave>[0])).toBe(true);
  expect(lastSavedAt()).not.toBeNull();
  expect(clearSave()).toBe(true);
  expect(lastSavedAt()).toBeNull();
});

it('štítek režimu v pauze respektuje God, Péráka a povodeň', async () => {
  const { sessionModeId } = await import('../../src/core/gameMode');
  expect(sessionModeId('real-life', true, false, false)).toBe('god');
  expect(sessionModeId('real-life', false, true, false)).toBe('hero');
  expect(sessionModeId('real-life', false, false, true)).toBe('flood');
  expect(sessionModeId('sports', false, false, false)).toBe('sports');
});

it('Nová hra po načtení obsazené pozice neuvádí staré uložení', async () => {
  const { useSaveTime, lastSavedAt } = await import('../../src/save/Save');
  useSaveTime({ savedAt: '2026-12-31T10:00:00.000Z' });
  expect(lastSavedAt()).toBe(Date.parse('2026-12-31T10:00:00.000Z'));
  useSaveTime(null);
  expect(lastSavedAt()).toBeNull();
});

it('nabídka i pauza čtou čas uložení jednou funkcí a v pražském čase', async () => {
  const { savedMoment, savedClockText, savedDateText } = await import('../../src/save/saveTime');
  expect(savedMoment({ savedAt: '' })).toBeNull();
  expect(savedMoment(null)).toBeNull();
  const ms = savedMoment({ savedAt: '2026-12-31T23:30:00.000Z' })!;
  expect(savedClockText(ms)).toBe('00:30');
  expect(savedDateText(ms)).toContain('2027');
});
