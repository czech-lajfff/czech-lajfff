import { afterEach, describe, expect, it } from 'vitest';
import { cs, en } from '../../src/i18n/dict';
import { ensureLanguage, setLanguage, setTouchUi, t } from '../../src/i18n';
import { helpContent } from '../../src/ui/helpContent';

const textOf = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? Object.values(value as Record<string, unknown>).join(' ')
      : '';

const DESKTOP_ONLY_ALLOWLIST = new Set([
  // Skryté na dotyku přes CSS (`body.touch #hud-help { display: none; }`).
  'hud.help',
  // Onboarding.render() na dotyku skryje tento odstavec a ukáže tři samostatné řádky s ikonami.
  'onboarding.step.controls',
  // Nabízené jen při `!input.touchMode` v `Game.ts:3518`.
  'veh.horn.hint',
  'veh.beam.hint',
  // Nastavení ovládání (`Menus.ts:250–252`): přemapování kláves, citlivost myši a dotyku, popis gamepadu.
  'set.key',
  'set.space',
  'set.mouse',
  'set.pad',
  'set.binding',
]);

const DESKTOP_KEY_RE_CS = /\{(?:Key[A-Z]|ShiftLeft|Space|Tab)\}|kláves\w*|mezerník\w*|\bmyš(?:i|í)?\b|klikn\w*|\bklik\b|kolečk\w*\s+myš|\bWASD\b|\bCtrl\+|\bAlt\+|\bF(?:[1-9]|1[0-2])\b|\bEsc\b|\b(?:stiskni|podrž|drž)\s+(?:[A-Z]\b|Shift|Space|Tab|Esc|WASD|E\/Q)/gi;
const DESKTOP_KEY_RE_EN = /\{(?:Key[A-Z]|ShiftLeft|Space|Tab)\}|\b(?:mouse|keyboard|spacebar|right-click|click|scroll wheel|arrow keys|WASD|Esc|Escape)\b|\bCtrl\+|\bAlt\+|\bF(?:[1-9]|1[0-2])\b|\b(?:press|hold)\s+(?:[A-Z]\b|Space\b|Tab\b|Esc\b|Escape\b|Shift\b)/gi;

const FORBIDDEN_IN_TOUCH_CS = /\{(?:Key[A-Z]|ShiftLeft|Space|Tab)\}|kláves\w*|mezerník\w*|\bmyš(?:i|í)?\b|klikn\w*|\bklik\b|\bWASD\b|\bCtrl\b|\bAlt\b|\bEsc\b/gi;
const FORBIDDEN_IN_TOUCH_EN = /\{(?:Key[A-Z]|ShiftLeft|Space|Tab)\}|\b(?:mouse|keyboard|spacebar|right-click|click|scroll wheel|arrow keys|WASD|Ctrl|Alt|Esc)\b/gi;

describe('pokrytí dotykových variant (.touch) ve slovníku', () => {
  afterEach(() => {
    setTouchUi(false);
    setLanguage('cs');
  });

  it('každý text zmiňující klávesu nebo myš má variantu .touch (mimo výslovně jen desktopové)', () => {
    const missing: string[] = [];
    for (const key of Object.keys(cs).sort()) {
      if (key.endsWith('.touch') || key.endsWith('.gamepad') || key.endsWith('Touch')) continue;
      if (`${key}.touch` in cs || `${key}Touch` in cs) continue;
      // Řádky nápovědy pro počítač; na dotyku helpContent() vrací jen 'phone.help.touchBody' (test níže).
      if (key.startsWith('help.row.')) continue;
      if (key.startsWith('set.bind.') || DESKTOP_ONLY_ALLOWLIST.has(key)) continue;
      const hitCs = textOf((cs as Record<string, unknown>)[key]).match(DESKTOP_KEY_RE_CS) ?? [];
      const hitEn = textOf((en as Record<string, unknown>)[key]).match(DESKTOP_KEY_RE_EN) ?? [];
      if (hitCs.length || hitEn.length) {
        missing.push(`${key}: ${[...new Set([...hitCs, ...hitEn])].join(', ')}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('nápověda na dotyku nepoužije řádky s klávesami', async () => {
    await ensureLanguage('en');
    for (const [lang, forbidden] of [['cs', FORBIDDEN_IN_TOUCH_CS], ['en', FORBIDDEN_IN_TOUCH_EN]] as const) {
      setLanguage(lang);
      const touch = helpContent({}, true);
      expect(touch.length).toBeGreaterThan(500);
      expect(touch).not.toContain('<kbd>');
      expect(touch.match(forbidden) ?? []).toEqual([]);
    }
  });

  it('každá varianta .touch má základní klíč a nezmiňuje klávesnici ani myš', () => {
    const orphans: string[] = [];
    const bad: string[] = [];
    for (const key of Object.keys(cs).sort()) {
      if (!key.endsWith('.touch')) continue;
      const base = key.slice(0, -6);
      if (!(base in cs)) orphans.push(key);
      const badCs = textOf((cs as Record<string, unknown>)[key]).match(FORBIDDEN_IN_TOUCH_CS) ?? [];
      const badEn = textOf((en as Record<string, unknown>)[key]).match(FORBIDDEN_IN_TOUCH_EN) ?? [];
      if (badCs.length || badEn.length) {
        bad.push(`${key}: ${[...new Set([...badCs, ...badEn])].join(', ')}`);
      }
    }
    expect(orphans).toEqual([]);
    expect(bad).toEqual([]);
  });

  it('t(waterSports.diveHelp), t(waste.tip) a t(god.panel) na dotyku vybírají variantu .touch', async () => {
    await ensureLanguage('en');
    setTouchUi(true);
    setLanguage('cs');
    expect(t('waterSports.diveHelp')).toContain('Běh');
    expect(t('waste.tip')).toBe('Podrž tlačítko E u zádi pro vyklopení.');
    expect(t('god.panel')).toBe('Božský režim');
    setLanguage('en');
    expect(t('waterSports.diveHelp')).toContain('Run');
    expect(t('waste.tip')).toBe('Hold the E button at the back to empty the bin.');
    expect(t('god.panel')).toBe('God mode');
  });
});
