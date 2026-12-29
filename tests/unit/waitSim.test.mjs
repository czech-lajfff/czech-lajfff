import { describe, expect, it, vi } from 'vitest';
import { waitInSim } from '../lib/sim-wait.mjs';

/** Stránka, jejíž simulace se za každé čekání posune o `step` sekund a hodiny o sekundu. */
function fakePage(step) {
  const game = { simTime: 10 };
  let clock = 0;
  vi.stubGlobal('window', { game });
  return {
    game,
    now: () => clock,
    evaluate: async (fn, arg) => fn(arg),
    waitForTimeout: async () => { clock += 1000; game.simTime += step; },
  };
}

describe('waitInSim', () => {
  it('vrátí hodnotu podmínky, i když čekání trvá dlouho ve skutečném čase', async () => {
    const page = fakePage(0.05);
    const value = await waitInSim(page, (at) => window.game.simTime >= at && 'hotovo', { sim: 30, arg: 20, now: page.now });
    expect(value).toBe('hotovo');
    expect(page.now()).toBeGreaterThan(30_000);
  });

  it('skončí po uplynutí meze v simulovaném čase', async () => {
    const page = fakePage(1);
    expect(await waitInSim(page, () => false, { sim: 5, now: page.now })).toBe(false);
    expect(page.game.simTime).toBeCloseTo(15);
  });

  it('skončí, když se simulace zastaví', async () => {
    const page = fakePage(0);
    expect(await waitInSim(page, () => false, { sim: 5, stall: 3000, now: page.now })).toBe(false);
    expect(page.now()).toBe(3000);
  });
});
