import { translate } from '../../src/i18n/core';
import { expect, it } from 'vitest';
import * as ui from '../../src/i18n/strings/ui';
import * as transit from '../../src/i18n/strings/transit';

for (const lang of ['cs', 'en'] as const) it('dotyková nápověda pro MHD používá názvy tlačítek – ' + lang, () => {
  const hint = translate(ui[lang], 'phone.help.body.touch', undefined, lang).split('<br>').find(line => line.includes(translate(ui[lang], 'touch.skip', undefined, lang)))!;
  expect(hint).toContain(translate(transit[lang], 'transit.getOffShort', undefined, lang));
  expect(hint).not.toMatch(/\bE\b/);
});
