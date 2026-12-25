import { expect, it } from 'vitest';
import { sanitizeSave, SAVE_VERSION } from '../../src/save/Save';

const def = { pos: [0, 0] as [number, number], heading: 0, money: 0 };
const tunnel = { id: 28273612, vehicle: 'car' };

it(`migrace v4 zachová ID trouby a převede statistiky kurýra do v${SAVE_VERSION}`, () => {
  const save = sanitizeSave({ v: 4, pos: [120, -340], tunnel, courier: { deliveries: 3 } }, def);
  expect(save).toMatchObject({ v: SAVE_VERSION, tunnel, jobs: { stats: { courier: { deliveries: 3 } } } });
});

it('neplatná poloha nebo ID nesmí zavést hráče do trouby', () => {
  expect(sanitizeSave({ v: 5, pos: null, tunnel }, def)?.tunnel).toBeUndefined();
  expect(sanitizeSave({ v: 5, pos: def.pos, tunnel: { id: 0.5 } }, def)?.tunnel).toBeUndefined();
});
