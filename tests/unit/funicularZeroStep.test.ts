import { describe, expect, it } from 'vitest';
import { FunicularDuty } from '../../src/transit/FunicularDuty';

describe('lanovkář', () => {
  it('snímek s nulovou délkou nezkazí zrychlení', () => {
    const duty = Object.assign(Object.create(FunicularDuty.prototype), {
      ctx: { input: { isDown: () => false }, hud: { notify: () => {} } },
      trackLength: () => 500, lastRoughAge: -Infinity,
    });
    const sh = { speed: 2, acceleration: 0, stopTarget: 400, progress: 10, age: 1, smoothEvents: 0, car: { speed: 2 }, counter: { speed: 2 } };
    duty.move(sh, 0);
    expect(sh.acceleration).toBe(0);
  });
});
