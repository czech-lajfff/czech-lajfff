import { describe, expect, it } from 'vitest';
import { gateCrossing, gateMissPenalty, gateTouchPenalty, isTrojaSlalomSeason, slalomResult, type SlalomGate } from './slalomLogic';

const gate: SlalomGate = { x: 0, z: 0, tx: 0, tz: 1, nx: 1, nz: 0, direction: 1, halfWidth: 0.6 };

describe('troja slalom rules', () => {
  it('is open only from April through October', () => {
    expect([1, 2, 3, 11, 12, 0, 4.5].map(isTrojaSlalomSeason)).toEqual([false, false, false, false, false, false, false]);
    expect([4, 5, 6, 7, 8, 9, 10].every(isTrojaSlalomSeason)).toBe(true);
  });

  it('recognises a gate crossing in the required direction, including movement between frames', () => {
    expect(gateCrossing({ x: 0, z: -1 }, { x: 0, z: 1 }, gate)).toBe('clear');
    expect(gateCrossing({ x: 0, z: 1 }, { x: 0, z: -1 }, gate)).toBe('miss');
    expect(gateCrossing({ x: 2, z: -1 }, { x: 2, z: 1 }, gate)).toBe('miss');
    expect(gateCrossing({ x: 0, z: -1 }, { x: 0, z: -0.1 }, gate)).toBeNull();
  });

  it('uses the slalom touch and missed-gate penalties once in the result', () => {
    expect(gateTouchPenalty(false)).toBe(0);
    expect(gateTouchPenalty(true)).toBe(2);
    expect(gateMissPenalty()).toBe(50);
    expect(slalomResult(63.4, 4)).toBeCloseTo(67.4);
    expect(slalomResult(-4, -2)).toBe(0);
  });
});
