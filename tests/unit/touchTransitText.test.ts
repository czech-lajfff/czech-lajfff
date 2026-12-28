import { afterEach, expect, it } from 'vitest';
import { setLanguage, setTouchUi, t } from '../../src/i18n';
import * as transit from '../../src/i18n/strings/transit';
import * as ui from '../../src/i18n/strings/ui';

it.each(['cs', 'en'] as const)('po nástupu na dotyku uvádí skutečné názvy tlačítek (%s)', lang => {
  const hint = transit[lang]['transit.boarded.touch'];
  expect(hint).toContain(transit[lang]['transit.getOffShort']);
  expect(hint).toContain(ui[lang]['touch.skip']);
  expect(hint).not.toMatch(/\bE\b/);
});

afterEach(() => {
  setTouchUi(false);
  setLanguage('cs');
});

it.each(['cs', 'en'] as const)('bez jízdenky odkáže na telefon bez klávesy P pouze na dotyku (%s)', lang => {
  setLanguage(lang);
  for (const key of ['metro.noTicket', 'transit.noTicketHint'] as const) {
    setTouchUi(false);
    expect(t(key)).toMatch(/\bP\b/);
    setTouchUi(true);
    expect(t(key)).toContain(ui[lang]['phone.app.tickets']);
    expect(t(key)).not.toMatch(/\bP\b/);
  }
});
