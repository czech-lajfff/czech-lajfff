import { expect, it } from 'vitest';
import { SAVE_VERSION, sanitizeSave, type SaveDefaults } from '../../src/save/Save';

const def: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };
const courier = { deliveries: 3, ratingSum: 12, earned: 120, last: { stars: 4, reward: 40 } };

it('save v4 přenese statistiky kurýra a nepřidá vlastní auto', () => {
  const migrated = sanitizeSave({ v: 4, money: 820, courier }, def);
  expect(migrated).toMatchObject({ v: SAVE_VERSION, money: 820, jobs: { stats: { courier } } });
  expect(migrated?.ownCar).toBeUndefined();
});

it('save v5 čte současně vlastní auto a statistiky jobs', () => {
  const ownCar = { body: 'hatchback', x: 120, z: -340, y: 7, h: 0.6, sinceAbs: 1796896800, ticket: true };
  const jobs = { version: 1, stats: { courier, taxi: { completed: 2, earned: 380 } }, interrupted: null };
  const saved = sanitizeSave({ v: 5, money: 1920, ownCar, jobs }, def);
  expect(saved).toMatchObject({ v: SAVE_VERSION, money: 1920, ownCar, jobs });
});
