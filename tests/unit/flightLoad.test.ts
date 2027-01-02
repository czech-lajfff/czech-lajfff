// Průlet je odložený modul: po výpadku sítě se hráč dozví, proč se nic nestalo.
import { expect, it, vi } from 'vitest';
import { Game } from '../../src/core/Game';

vi.mock('../../src/benchmark/flight', () => { throw new Error('síť'); });

it('nezdařené stažení průletu ohlásí hráči', async () => {
  const notify = vi.fn(), off = { active: false, busy: () => false };
  const game = {
    started: true, canTravel: true, custody: { hasPendingCase: false }, missions: off, jobs: {}, taxi: off,
    roads: { courier: {} }, fireCall: off, tow: {}, sport: off, autoWatch: off,
    setPaused() {}, phone: { discardSuspended() {} }, settingsMenu: { close() {} }, save() {}, hud: { notify },
  };
  await expect(Game.prototype.runFlight.call(game as unknown as Game)).resolves.toBeUndefined();
  expect(notify).toHaveBeenCalledWith(expect.any(String), 'bad');
});
