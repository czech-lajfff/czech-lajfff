import { describe, expect, it } from 'vitest';
import {
  assertiveTemperament, chooseFightTarget, counterCost, fleeingDirection,
  punchCost, punchImpact, playerRole, shouldBreakFight, startsDefensiveFight,
} from '../../src/law/brawlLogic';

describe('street fight logic', () => {
  it('selects only an available person in front, within reach and at the same level', () => {
    const player = { x: 0, y: 0, z: 0, heading: 0 };
    const people = [
      { id: 1, x: 0, y: 0, z: 1.4, available: true },
      { id: 2, x: 0, y: 0, z: 1.1, available: true },
      { id: 3, x: 0, y: 0, z: -0.4, available: true },
      { id: 4, x: 0, y: 2.1, z: 0.4, available: true },
      { id: 5, x: 0.5, y: 0, z: 0.8, available: false },
    ];
    expect(chooseFightTarget(player, people)?.id).toBe(2);
  });

  it('boxing and strength training lower effort and improve control without lethal damage', () => {
    expect(punchCost(5000, 5000)).toBeLessThan(punchCost(0, 0));
    expect(punchImpact(5000, 5000)).toBeGreaterThan(punchImpact(0, 0));
    expect(punchImpact(1e9, 1e9)).toBeLessThanOrEqual(0.52);
    expect(counterCost(true)).toBeLessThan(counterCost(false));
  });

  it('only a close sprint collision with an assertive pedestrian can start a defensive encounter', () => {
    const contact = { enabled: true, assertive: true, speed: 5.2, distance: 0.8, height: 0.4, cooldown: 0 };
    expect(startsDefensiveFight(contact)).toBe(true);
    expect(startsDefensiveFight({ ...contact, enabled: false })).toBe(false);
    expect(startsDefensiveFight({ ...contact, speed: 4.9 })).toBe(false);
    expect(startsDefensiveFight({ ...contact, distance: 1.2 })).toBe(false);
    expect(startsDefensiveFight({ ...contact, assertive: false })).toBe(false);
    expect(playerRole('player')).toBe('initiator');
    expect(playerRole('pedestrian')).toBe('defender');
  });

  it('assigns stable varied bystander reactions and a rarity-limited assertive temperament', () => {
    expect(assertiveTemperament(17)).toBe(assertiveTemperament(17));
    expect(Array.from({ length: 100 }, (_, i) => Number(assertiveTemperament(i))).reduce((a, b) => a + b, 0)).toBeLessThan(15);
  });

  it('ends an exchange when the opponent is far away or no longer visible', () => {
    expect(shouldBreakFight(5, true)).toBe(false);
    expect(shouldBreakFight(9, true)).toBe(true);
    expect(shouldBreakFight(5, false)).toBe(true);
    expect(fleeingDirection(1, 0, -1, 0)).toBe(-1);
    expect(fleeingDirection(1, 0, 1, 0)).toBe(1);
  });
});
