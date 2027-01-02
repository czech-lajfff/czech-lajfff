import { expect, it } from 'vitest';
import { bootEn } from '../../src/i18n/bootStrings';
import { en as mobility } from '../../src/i18n/strings/mobility';
import { en } from '../../src/i18n/strings/ui';
import { LANDMARKS } from '../../src/data/landmarks';

it('v úvodní nápovědě je B výslovně skateboard, ne nástup do MHD', () => {
  expect(mobility['skate.board']).toBe('Skate');
  expect(en['hud.help']).toContain('B skateboard');
});

it('návštěvník najde most z průvodce i výletu pod jeho názvem z taxi', () => {
  expect(en['onboarding.step.bridge']).toContain('from Old Town to Malá Strana');
  const bridge = LANDMARKS.find(place => place.id === 'karluv-most')!;
  for (const hint of [en['onboarding.step.bridge'], en['trip.step.bridge']]) {
    expect(hint).toContain('Charles Bridge');
    expect(hint).toContain(bridge.name);
  }
});

it('nabídka při načítání i po něm používá stejnou výzvu k novému začátku', () => {
  expect(bootEn['ui.newGame']).toBe('Start fresh');
  expect(en['ui.newGame']).toBe(bootEn['ui.newGame']);
});
