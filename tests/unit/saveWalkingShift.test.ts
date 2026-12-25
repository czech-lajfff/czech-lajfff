import { expect, it } from 'vitest';
import { SAVE_VERSION, sanitizeSave, type SaveDefaults } from '../../src/save/Save';
import type { Shift } from '../../src/activities/jobs/shift';

const def: SaveDefaults = { pos: [0, 0], heading: 0, money: 1500 };
const shift: Shift = { job: 'leaflets', done: 2, elapsed: 19, work: 3, until: 10000 };
const courier = { deliveries: 3, ratingSum: 12, earned: 120, last: { stars: 4, reward: 40 } };
const lodging = { id: 17, day: 20797, nights: 2, paid: true };

it('save v4 oddělí starou pěší směnu v jobs od statistik kurýra a ubytování', () => {
  const saved = sanitizeSave({ v: 4, courier, jobs: shift, lodging }, def);
  expect(saved).toMatchObject({ v: SAVE_VERSION, walkingShift: shift, jobs: { stats: { courier } }, lodging });
  expect(saved?.jobs).not.toHaveProperty('job');
});

it('save v5 nepoužije statistiky jako směnu ani neobnoví výslovně ukončenou směnu', () => {
  expect(sanitizeSave({ v: 5, jobs: { stats: { courier } } }, def)?.walkingShift).toBeUndefined();
  const windows = { ...shift, job: 'windows' };
  expect(sanitizeSave({ v: 5, partTimeShift: windows }, def)?.walkingShift).toEqual(windows);
  expect(sanitizeSave({ v: 5, jobs: shift, partTimeShift: windows, walkingShift: null }, def)?.walkingShift).toBeNull();
});
