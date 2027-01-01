import { afterEach, expect, it } from 'vitest';
import { getLanguage, onLanguageChange, setLanguage } from '../../src/i18n';
import { defaultSettings, type Settings } from '../../src/settings/Settings';
import { bindTitleHelp } from '../../src/ui/titleHelp';

const original = getLanguage();
afterEach(() => {
  setLanguage(original);
});

it.each(['cs', 'en'] as const)('úvodní nápověda sleduje jazyk a vlastní klávesy (%s)', lang => {
  setLanguage(lang);
  const game = { settings: defaultSettings('medium', lang), settingsChanged: [] as ((s: Settings) => void)[], touch: null as Parameters<typeof bindTitleHelp>[1]['touch'] };
  game.settings.bindings = { KeyW: 'ArrowUp', KeyE: 'ArrowRight' };
  const help = { innerHTML: '', querySelectorAll: (() => []) as unknown as HTMLElement['querySelectorAll'] };
  const count = onLanguageChange.length;
  const release = bindTitleHelp(help, game);
  try {
    expect(help.innerHTML).toContain(lang === 'cs' ? 'Pohyb a kamera' : 'Movement and camera');
    expect(help.innerHTML).toContain('<kbd>↑</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');
    expect(help.innerHTML).toContain('<kbd>→</kbd>');
    expect(help.innerHTML.match(/<section>/g)).toHaveLength(3);
    expect(help.innerHTML.match(/<details data-help-section=/g)).toHaveLength(2);
    setLanguage(lang === 'cs' ? 'en' : 'cs');
    expect(help.innerHTML).toContain(lang === 'cs' ? 'Movement and camera' : 'Pohyb a kamera');
    expect(help.innerHTML).toContain('<kbd>↑</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');
    game.settings.bindings = { KeyW: 'ArrowDown' };
    for (const update of game.settingsChanged) update(game.settings);
    expect(help.innerHTML).toContain('<kbd>↓</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');
    expect(help.innerHTML).not.toMatch(/\{Key[WE]\}/);
    game.touch = {} as NonNullable<typeof game.touch>;
    setLanguage(lang);
    expect(help.innerHTML).toContain('joystick');
    expect(help.innerHTML).not.toContain('<kbd>↓</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>');
  } finally {
    release();
  }
  expect(onLanguageChange).toHaveLength(count);
  expect(game.settingsChanged).toHaveLength(0);
});
