import { expect, it } from 'vitest';
import * as transit from '../../src/i18n/strings/transit';
import * as ui from '../../src/i18n/strings/ui';

it.each(['cs', 'en'] as const)('po nástupu na dotyku uvádí skutečné názvy tlačítek (%s)', lang => {
  const hint = transit[lang]['transit.boarded.touch'];
  expect(hint).toContain(transit[lang]['transit.getOffShort']);
  expect(hint).toContain(ui[lang]['touch.skip']);
  expect(hint).not.toMatch(/\bE\b/);
});
