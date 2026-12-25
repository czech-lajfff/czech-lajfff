import { expect, it } from 'vitest';
import { advanceEnergy, resumeEnergy, afterPurchase, movementEffort, readEnergy, sprintSpeed } from '../../src/player/energy';
import { sanitizeSave, SAVE_VERSION } from '../../src/save/Save';

const H = 3600000, full = { ...readEnergy(), at: H };
it('bdění trvá 16 skutečných hodin, zátěž úbytek zvýší jen za pohybu', () => {
  expect(advanceEnergy(full, 17*H, 'awake').level).toBe(0);
  for (const [activity, loss] of [['awake', 6.25], ['walk', 10], ['run', 25], ['swim', 25], ['bike', 15], ['off', 0]] as const) {
    expect(advanceEnergy(full, H + H/2, activity).level).toBe(100 - loss/2);
  }
  expect(movementEffort(false, false, 5, false)).toBe('awake');
  expect(movementEffort(false, false, 5, true)).toBe('bike');
  expect(movementEffort(true, true, 0, false)).toBe('awake');
  expect(movementEffort(true, true, 1, false)).toBe('swim');
});
it('návrat ze spánku započte jen uplynulé hodiny; posun hodin zpět není odměna', () => {
  const bed = advanceEnergy({ ...full, level: 0 }, H, 'sleep');
  expect(resumeEnergy(bed, H/2).level).toBe(0);
  expect(resumeEnergy(bed, 3*H).level).toBe(25);
  expect(resumeEnergy(bed, 10*H).level).toBe(100);
});
it('mimo postel se energie obnovuje polovičním tempem a ani po týdnu nepřekročí strop noclehu', () => {
  const away = { ...full, level: 10 };
  expect(resumeEnergy(away, 11*H)).toEqual({ level: 72.5, at: 11*H, rest: 'awake' });
  const week = away.at + 7*24*H;
  expect(resumeEnergy(away, week).level).toBe(75);
  expect(resumeEnergy({ ...away, level: 90 }, week).level).toBe(90);
  expect(resumeEnergy({ ...away, rest: 'sleep' }, week).level).toBe(100);
  expect(resumeEnergy({ ...away, rest: 'off' }, week).level).toBe(10);
});
it('jídlo a nealko trochu pomohou, alkohol a suvenýr nikoli; zpomalí jen unavený sprint', () => {
  expect(afterPurchase(99, 'item.svickova')).toBe(100);
  expect(afterPurchase(20, 'item.water')).toBe(21);
  for (const key of ['item.beer', 'item.magnet']) expect(afterPurchase(20, key)).toBe(20);
  expect(sprintSpeed(24)).toBeLessThan(sprintSpeed(25));
});
it('v3 začne odpočatá bez zpětného účtování bdění a zachová kondici', () => {
  expect(sanitizeSave({ v: 3, skills: { fitness: 77 } }, { pos: [0,0], heading: 0, money: 0 }))
    .toMatchObject({ v: SAVE_VERSION, skills: { fitness: 77 }, energy: readEnergy() });
  expect(readEnergy({ level: Infinity, at: -1, rest: 'x' })).toEqual(readEnergy());
});
