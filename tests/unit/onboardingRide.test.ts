import { expect, it } from 'vitest';
import { Onboarding } from '../../src/ui/Onboarding';
import { ONBOARDING_STEPS } from '../../src/ui/onboardingLogic';

for (const step of ['controls', 'photo', 'bridge', 'tram', 'phone', 'ticket'] as const) {
  it('při jízdě pozastaví jen pěší pokyny a po výstupu vrátí stejný krok – ' + step, () => {
    const game = { canTravel: false, input: {}, law: {} };
    const state = { v: 1, done: ONBOARDING_STEPS.slice(0, ONBOARDING_STEPS.indexOf(step)) };
    const guide = Object.assign(Object.create(Onboarding.prototype), { game, state });
    expect(guide.covered).toBe(['controls', 'photo', 'bridge'].includes(step));
    game.canTravel = true;
    expect(guide.covered).toBe(false);
    expect(guide.state).toBe(state);
  });
}
