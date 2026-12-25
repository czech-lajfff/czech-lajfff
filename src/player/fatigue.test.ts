import { expect, it } from 'vitest';
import { walkSpeed, recovery, staminaCap, yawnPose, DrowsyDriver } from './fatigue';

it('odpočatý chodí normálně, vyčerpaný má kratší sprint a občas zívne', () => {
  expect(walkSpeed(25)).toBe(2.4);
  expect(walkSpeed(0)).toBeLessThan(walkSpeed(20));
  expect(staminaCap(0)).toBeLessThan(0.4);
  expect(recovery(39)).toBeLessThan(recovery(40));
  expect(yawnPose(10, 6.2)).toBeCloseTo(1);
  expect(yawnPose(10, 9)).toBe(0);
  expect(yawnPose(40, 6.2)).toBe(0);
});

it('třísekundové zpomalení jen na silnici za pohybu, v noci kratší odstup', () => {
  for (const [hour, interval] of [[3, 35], [12, 60]]) {
    const d = new DrowsyDriver();
    expect(d.update(9, false, 5, hour, 1)).toBe(false);
    expect(d.update(10, true, 5, hour, 1)).toBe(false);
    expect(d.update(9, true, 0, hour, 1)).toBe(false);
    for (let i = 0; i <= interval; i++) {
      expect(d.update(9, true, 5, hour, 1)).toBe(i < 3 || i === interval);
      expect(d.warning).toBe(i === 0 || i === interval);
    }
  }
});
