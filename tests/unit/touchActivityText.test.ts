import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage, setTouchUi, t, type TKey } from '../../src/i18n';
import * as ui from '../../src/i18n/strings/ui';
import { visibleButtons } from '../../src/ui/TouchControls';

/** jména kláves, gamepadu a nevyplněné zástupky; `E` je popisek dotykového tlačítka (`\b` u háčků nestačí) */
const KEYS = /\{Key|\{Space|kláves|mezerník|gamepad|čtverec|WASD|Square|(?<![\p{L}\p{N}])(Shift|Esc|Space|[ADSWFPQ])(?![\p{L}\p{N}])/u;

const TEXTS: TKey[] = ['sled.help', 'sled.dark', 'ski.help', 'hero.hud.controls', 'hero.hud.glide', 'law.cellExercise.progress',
  'taxi.offer', 'taxi.offerAgreed', 'police.intersection.controls', 'waterSports.diveHelp'];

afterEach(() => {
  setTouchUi(false);
  setLanguage('cs');
});

describe.each(['cs', 'en'] as const)('dotykové pokyny bez kláves (%s)', lang => {
  it.each(TEXTS)('%s', key => {
    setLanguage(lang);
    setTouchUi(false);
    const desktop = t(key);
    setTouchUi(true);
    const touch = t(key, { seconds: 30, hits: 2 });
    expect(touch).not.toBe(desktop);
    expect(touch).not.toMatch(KEYS);
  });

  it('jmenuje tlačítka, která na displeji opravdu jsou', () => {
    setLanguage(lang);
    setTouchUi(true);
    expect(t('ski.help')).toContain(ui[lang]['ski.touch.doublePole']);
    expect(t('hero.hud.controls')).toContain(ui[lang]['touch.jump']);
    expect(t('law.cellExercise.progress', { seconds: 30, hits: 0 })).toContain(t('law.cellExercise.beat'));
  });
});

it('při cvičení v cele má dotyk tlačítko na rytmus a na ukončení', () => {
  expect(visibleButtons({ ctx: 'cell-exercise' })).toEqual(['beat', 'close']);
});

it('taxikář na dotyku může nabídku odmítnout tlačítkem', () => {
  expect(visibleButtons({ ctx: 'vehicle', canDecline: true })).toContain('decline');
  expect(visibleButtons({ ctx: 'vehicle' })).not.toContain('decline');
});
