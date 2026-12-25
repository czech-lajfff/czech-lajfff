import { expect, it } from 'vitest';
import { energyDrainEnabled } from '../../src/core/gameMode';

it('depletes energy only in Real life mode, never in god mode', () => {
  expect(energyDrainEnabled('real-life')).toBe(true);
  expect(energyDrainEnabled('sports')).toBe(false);
  expect(energyDrainEnabled('real-life', true)).toBe(false);
  expect(energyDrainEnabled('sports', true)).toBe(false);
});
