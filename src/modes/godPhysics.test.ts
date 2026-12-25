import { describe, expect, it } from 'vitest';
import { GOD_GRAVITY, GOD_ICE_GRIP, isGodGravity, nearestCandidate, planarVelocityStep } from './godPhysics';

describe('fyzika božského režimu', () => {
  it('používá gravitační zrychlení povrchu Země, Marsu a Měsíce', () => {
    expect(GOD_GRAVITY).toEqual({ earth: 9.81, mars: 3.73, moon: 1.62, zero: 0 });
    expect(isGodGravity('moon')).toBe(true);
    expect(isGodGravity('jupiter')).toBe(false);
  });

  it('kluzký povrch ponechá postavě boční skluz a po puštění výrazně zpomalí její zastavení', () => {
    const normal = planarVelocityStep(0, 4, 0, 0, 12, 1, 0.2);
    const ice = planarVelocityStep(0, 4, 0, 0, 12, GOD_ICE_GRIP, 0.2);
    expect(normal[1]).toBeLessThan(0.4);
    expect(ice[1]).toBeGreaterThan(3);

    const turn = planarVelocityStep(4, 0, 0, 4, 12, GOD_ICE_GRIP, 0.2);
    expect(turn[0]).toBeGreaterThan(3);
    expect(turn[1]).toBeGreaterThan(0);
  });

  it('vybere nejbližší volný bod a nikdy nevrátí nebezpečný kandidát', () => {
    const choices = [{ x: 8, z: 0, id: 'near-blocked' }, { x: 0, z: 12, id: 'far' }, { x: -5, z: 0, id: 'near-safe' }];
    expect(nearestCandidate({ x: 0, z: 0 }, choices, c => c.id !== 'near-blocked')?.id).toBe('near-safe');
    expect(nearestCandidate({ x: 0, z: 0 }, choices, () => false)).toBeNull();
  });
});
