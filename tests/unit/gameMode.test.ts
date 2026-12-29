import { expect, it } from 'vitest';
import { autoCatchUpAllowed, energyDrainEnabled } from '../../src/core/gameMode';

it('depletes energy only in Real life mode, never in god mode', () => {
  expect(energyDrainEnabled('real-life')).toBe(true);
  expect(energyDrainEnabled('sports')).toBe(false);
  expect(energyDrainEnabled('real-life', true)).toBe(false);
  expect(energyDrainEnabled('sports', true)).toBe(false);
});

it('dopočítá Auto Life v Real life (God má stejný gameMode), ve Sportech a u Péráka ne', () => {
  expect(autoCatchUpAllowed('real-life')).toBe(true);
  expect(autoCatchUpAllowed('sports')).toBe(false);
  expect(autoCatchUpAllowed('real-life', true)).toBe(false);
});
