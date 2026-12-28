import { expect, it } from 'vitest';
import { cs, en } from '../../src/i18n/dict';
import { translate } from '../../src/i18n/core';
import { actions } from '../../src/settings/bindings';
import { helpKeys } from '../../src/ui/keyLabels';

it.each(['cs', 'en'] as const)('fotografování používá nastavené klávesy (%s)', lang => {
  const dict = lang === 'cs' ? cs : en;
  const keys = helpKeys({ KeyC: 'KeyY', KeyE: 'KeyU' });
  for (const key of ['zoo.welcome', 'zoo.passIntro', 'talk.request', 'places.viewpoint']) {
    expect(translate(dict, key, keys, lang), key).toContain('Y');
    expect(translate(dict, key + '.touch', keys, lang), key).toContain('📷');
  }
  expect(translate(dict, 'places.viewpoint', keys, lang)).toContain('U =');
});

it('slovníky nepřidávají napevno psané přemapovatelné klávesy', () => {
  const found = new Set<string>();
  const letters = new Set(actions.filter(a => a.startsWith('Key')).map(a => a.slice(3)));
  for (const dict of [cs, en]) for (const [key, value] of Object.entries(dict)) {
    if (key.endsWith('.touch')) continue;
    for (const text of typeof value === 'string' ? [value] : Object.values(value)) {
      if (typeof text !== 'string') continue;
      for (const m of text.matchAll(/(?:[Pp]ress |[Ss]tiskni |[Kk]lávesou |<kbd>|\()([A-Z])(?![\p{L}\p{N}])/gu)) {
        if (letters.has(m[1])) found.add(key);
      }
    }
  }
  expect([...found].sort()).toEqual([]);
});

it.each(['cs', 'en'] as const)('dřívější výjimky ukazují přemapované klávesy (%s)', lang => {
  const dict = lang === 'cs' ? cs : en;
  const keys = helpKeys({ KeyE: 'KeyU', KeyF: 'KeyY', KeyG: 'KeyZ', KeyW: 'KeyI' });
  for (const key of ['courier.loadBasket', 'courier.loadFoot', 'mhdMuseum.lineBoardHint', 'parkour.intro', 'running.controls', 'tram.shiftStart']) {
    expect(translate(dict, key, { ...keys, line: '22', headsign: 'X' }, lang), key).toMatch(/\bU\b/);
  }
  for (const key of ['air.landedHint', 'phone.taxi.hint']) expect(translate(dict, key, keys, lang), key).toContain('(Y)');
  expect(translate(dict, 'flight.hint.gear', keys, lang)).toContain('(Z)');
  expect(translate(dict, 'flight.hint.high', keys, lang)).toContain('(I)');
});
