import { describe, expect, it } from 'vitest';
import { nextMove, type MoveInput, type MoveState } from '../../src/player/moveState';

const ground: MoveInput = {
  grounded: true, vy: 0, moving: false, running: false, actionPressed: false,
  gripHeld: false, sideways: false, ledge: null, finished: false,
};
const step = (s: MoveState, input: Partial<MoveInput> = {}) => nextMove(s, { ...ground, ...input });
const ledge = { rise: 1.2, clearAbove: true, clearSide: true };
const grip = { grounded: false, gripHeld: true, ledge };

describe('pěší pohyb', () => {
  it('přepíná klid, chůzi a běh jen s pohybem', () => {
    expect(step('idle', { moving: true })).toBe('walk');
    expect(step('walk', { moving: true, running: true })).toBe('run');
    expect(step('run', { running: true })).toBe('idle');
  });
  it('vyskočí jen ze země, na vrcholu začne padat', () => {
    expect(step('run', { actionPressed: true })).toBe('jump');
    expect(step('jump', { grounded: false, vy: 5 })).toBe('jump');
    expect(step('jump', { grounded: false, vy: 0 })).toBe('fall');
    expect(step('walk', { grounded: false, actionPressed: true, vy: -1 })).toBe('fall');
  });
  it('měkký kontakt nezablokuje krok', () => {
    expect(step('fall', { vy: -3.99 })).toBe('idle');
    expect(step('fall', { vy: -5.2, levelJump: true })).toBe('idle');
    expect(step('fall', { vy: -3.99, moving: true })).toBe('walk');
  });
  it.each([[4, 'stagger'], [5.2, 'stagger'], [6.99, 'stagger'], [7, 'roll'], [11.99, 'roll'], [12, 'hardLand']] as const)(
    'dopad při %s m/s: %s až do zotavení', (speed, result) => {
      expect(step('fall', { vy: -speed, actionPressed: true })).toBe(result);
      expect(step(result, { actionPressed: true })).toBe(result);
      expect(step(result, { finished: true, moving: true })).toBe('walk');
      expect(step(result, { grounded: false })).toBe('fall');
    });
  it('výlez má přednost před skokem pouze na volnou hranu do 1,2 m', () => {
    const action = { actionPressed: true, ledge };
    expect(step('idle', action)).toBe('climb');
    for (const change of [{ rise: 1.201 }, { rise: 0 }, { clearAbove: false }]) {
      expect(step('walk', { ...action, ledge: { ...ledge, ...change } })).toBe('jump');
    }
    expect(step('climb', grip)).toBe('climb');
    expect(step('climb', { grounded: false })).toBe('fall');
    expect(step('climb', { finished: true })).toBe('idle');
  });
  it('úchop, ručkování podél průchozí hrany, výlez nebo puštění', () => {
    expect(step('fall', { ...grip, gripHeld: false })).toBe('fall');
    expect(step('fall', grip)).toBe('hang');
    expect(step('hang', { ...grip, sideways: true })).toBe('shimmy');
    expect(step('shimmy', { ...grip, sideways: true, ledge: { ...ledge, clearSide: false } })).toBe('hang');
    expect(step('hang', { ...grip, actionPressed: true })).toBe('climb');
    expect(step('hang', { ...grip, ledge: null })).toBe('fall');
    expect(step('shimmy', { ...grip, gripHeld: false })).toBe('fall');
  });
});
