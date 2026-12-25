import { describe, expect, it } from 'vitest';
import { LAMP_HACK_DURATION, LAMP_HACK_RANGE, lampBlinkOn, lampPuzzle, lampPuzzleSeed, matchesLampPuzzle, visibleLampTargets } from '../../src/city/lampHackLogic';

describe('fictional lamp-terminal puzzle', () => {
  it('uses a repeatable pattern from the stable target identity', () => {
    const seed = lampPuzzleSeed('128,456,1');
    expect(lampPuzzle(seed)).toEqual(lampPuzzle(seed));
    expect(lampPuzzleSeed('128,456,1')).toBe(seed);
    expect(lampPuzzleSeed('128,457,1')).not.toBe(seed);
    expect(lampPuzzle(seed)).toHaveLength(3);
    expect(lampPuzzle(seed).every((symbol) => symbol >= 0 && symbol < 4)).toBe(true);
  });

  it('accepts only the complete exact pattern', () => {
    const goal = lampPuzzle(0x245);
    expect(matchesLampPuzzle(goal, [...goal])).toBe(true);
    expect(matchesLampPuzzle(goal, [...goal.slice(0, 2), (goal[2] + 1) % 4])).toBe(false);
    expect(matchesLampPuzzle(goal, goal.slice(0, 2))).toBe(false);
  });

  it('includes the 30 m boundary, filters blocked targets, and sorts nearest first', () => {
    const targets = [
      { id: 'outside', x: LAMP_HACK_RANGE + 0.01, z: 0, enabled: true, remaining: 0, busy: false },
      { id: 'blocked', x: 2, z: 0, enabled: true, remaining: 0, busy: false },
      { id: 'near', x: 3, z: 0, enabled: true, remaining: 0, busy: false },
      { id: 'edge', x: LAMP_HACK_RANGE, z: 0, enabled: true, remaining: 0, busy: false },
    ];
    expect(visibleLampTargets(targets, 0, 0, (target) => target.id !== 'blocked').map((target) => target.id))
      .toEqual(['near', 'edge']);
  });

  it('uses a one-minute temporary effect in the game clock', () => {
    expect(LAMP_HACK_DURATION).toBe(60);
  });

  it('blinks slowly with a stable 0.65 s phase rather than strobing', () => {
    expect(lampBlinkOn(100, 100)).toBe(true);
    expect(lampBlinkOn(100, 100.64)).toBe(true);
    expect(lampBlinkOn(100, 100.65)).toBe(false);
    expect(lampBlinkOn(100, 101.31)).toBe(true);
  });
});
