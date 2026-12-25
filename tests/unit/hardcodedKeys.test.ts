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
  // Starší pokyny mimo tento zásah. Při opravě lze položku vyřadit i samostatně.
  const known = new Set([
    'air.landedHint', 'air.runwayClear', 'boxing.control', 'courier.loadBasket', 'courier.loadFoot',
    'flight.hint.flaps', 'flight.hint.gear', 'flight.hint.high', 'mhdMuseum.lineBoardHint', 'parkour.intro',
    'phone.taxi.hint', 'running.controls', 'tram.shiftStart', 'trip.hint',
  ]);
  const found = new Set<string>();
  const letters = new Set(actions.filter(a => a.startsWith('Key')).map(a => a.slice(3)));
  for (const dict of [cs, en]) for (const [key, value] of Object.entries(dict)) {
    if (key.endsWith('.touch')) continue;
    for (const text of typeof value === 'string' ? [value] : Object.values(value)) {
      if (typeof text !== 'string') continue;
      for (const m of text.matchAll(/(?:[Pp]ress |[Ss]tiskni |[Kk]lávesou |<kbd>|\()([A-Z])(?![\p{L}\p{N}])/gu)) {
        if (letters.has(m[1]) && !known.has(key)) found.add(key);
      }
    }
  }
  expect([...found].sort()).toEqual([]);
});
