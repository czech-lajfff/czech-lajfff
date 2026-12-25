import { describe, expect, it } from 'vitest';
import { actionFor, effectActive, effectRemaining, motionProgress, startHackEffect, type Hackable } from '../../src/city/hackable';

describe('temporary Hackable contract', () => {
  it('models active time and restoration using the continuous simulation clock', () => {
    const effect = startHackEffect('lamp-blink', 120, 60)!;
    expect(effect).toEqual({ actionId: 'lamp-blink', startedAt: 120, until: 180 });
    expect(effectActive(effect, 120)).toBe(true);
    expect(effectRemaining(effect, 179.5)).toBe(0.5);
    expect(effectActive(effect, 180)).toBe(false);
    expect(effectRemaining(null, 120)).toBe(0);
  });

  it('rejects invalid durations rather than creating a permanent effect', () => {
    expect(startHackEffect('open', 10, 0)).toBeNull();
    expect(startHackEffect('open', Number.NaN, 10)).toBeNull();
    expect(startHackEffect('open', 10, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('moves a physical prop smoothly up, holds it, and moves back before the lease ends', () => {
    const effect = startHackEffect('gate-open', 10, 40)!;
    expect(motionProgress(effect, 10)).toBe(0);
    expect(motionProgress(effect, 11.1)).toBeGreaterThan(0.45);
    expect(motionProgress(effect, 14)).toBe(1);
    expect(motionProgress(effect, 48)).toBeGreaterThan(0.4);
    expect(motionProgress(effect, 50)).toBe(0);
  });

  it('resolves an action from the owner’s current state, so expired or unavailable actions cannot be replayed', () => {
    const device: Hackable = {
      id: 'camera-1', kind: 'camera', labelKey: 'hack.device.camera', x: 0, z: 0,
      state: (now) => ({ active: now < 30, remaining: Math.max(0, 30 - now), actions: now < 30 ? [] : [{ id: 'loop', duration: 1, effectDuration: 20 }] }),
      activate: () => true,
    };
    expect(actionFor(device, 'loop', 20)).toBeNull();
    expect(actionFor(device, 'loop', 30)?.effectDuration).toBe(20);
  });
});
