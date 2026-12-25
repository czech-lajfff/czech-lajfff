import { afterEach, expect, it } from 'vitest';
import { getLanguage, onLanguageChange, setLanguage, setTouchUi } from '../../src/i18n';
import { defaultSettings, type Settings } from '../../src/settings/Settings';
import { bindTitleHelp } from '../../src/ui/titleHelp';

const original = getLanguage();
afterEach(() => {
  setTouchUi(false);
  setLanguage(original);
});

it.each(['cs', 'en'] as const)('úvodní nápověda sleduje jazyk a vlastní klávesy (%s)', lang => {
  setLanguage(lang);
  const game = { settings: defaultSettings('medium', lang), settingsChanged: [] as ((s: Settings) => void)[] };
  game.settings.bindings = { KeyW: 'ArrowUp', KeyE: 'ArrowRight' };
  const help = { innerHTML: '' };
  const count = onLanguageChange.length;
  const release = bindTitleHelp(help, game);
  try {
    expect(help.innerHTML).toContain(lang === 'cs' ? 'Pohyb:' : 'Moving:');
    expect(help.innerHTML).toContain('↑ASD');
    expect(help.innerHTML).toContain('→');
    setLanguage(lang === 'cs' ? 'en' : 'cs');
    expect(help.innerHTML).toContain(lang === 'cs' ? 'Moving:' : 'Pohyb:');
    expect(help.innerHTML).toContain('↑ASD');
    game.settings.bindings = { KeyW: 'ArrowDown' };
    for (const update of game.settingsChanged) update(game.settings);
    expect(help.innerHTML).toContain('↓ASD');
    expect(help.innerHTML).not.toMatch(/\{Key[WE]\}/);
    setTouchUi(true);
    setLanguage(lang);
    expect(help.innerHTML).toContain('joystick');
    expect(help.innerHTML).not.toContain('↓ASD');
  } finally {
    release();
  }
  expect(onLanguageChange).toHaveLength(count);
  expect(game.settingsChanged).toHaveLength(0);
});
