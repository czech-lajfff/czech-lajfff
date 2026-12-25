import { describe, expect, it } from 'vitest';
import {
  assessDive, DIVE_BOARD, diveBoardHeight, diveSpinRate, lidoOpen, swimmerSpeed, swimmerStamina,
} from '../../src/sports/waterSportsLogic';

describe('waterSportsLogic okraje', () => {
  it('swimmerSpeed proud ořízne na ±0,5 m/s a celkovou rychlost drží nad nulou', () => {
    expect(swimmerSpeed(0, 1, 10)).toBeCloseTo(swimmerSpeed(0, 1, 0.5), 12);
    expect(swimmerSpeed(0, 1, 10)).toBeCloseTo(1.08, 12);
    expect(swimmerSpeed(0, 1, -10)).toBeCloseTo(swimmerSpeed(0, 1, -0.5), 12);
    // Základ 0,58 při plné kondici minus 0,5 je pod podlahou 0,2.
    expect(swimmerSpeed(0, 1, -10)).toBe(0.2);
    expect(swimmerSpeed(0, 0, -10)).toBe(0.2);
  });

  it('swimmerStamina při záporném čase zůstává plná a po dlouhém čase padne na nulu', () => {
    expect(swimmerStamina(5000, 6, -100)).toBe(1);
    expect(swimmerStamina(5000, 6, 0)).toBe(1);
    expect(swimmerStamina(5000, 6, 100000)).toBe(0);
    const half = swimmerStamina(5000, 6, 60);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
  });

  it('lidoOpen ve všední dny končí ve 22:00, v pátek a o víkendu ve 23:30', () => {
    // Středa (3): otevřeno 12:00–22:00.
    expect(lidoOpen(7, 3, 12 * 3600)).toBe(true);
    expect(lidoOpen(7, 3, 22 * 3600 - 1)).toBe(true);
    expect(lidoOpen(7, 3, 22 * 3600)).toBe(false);
    // Pátek (5): zavírá 23:30.
    expect(lidoOpen(7, 5, 23.5 * 3600 - 1)).toBe(true);
    expect(lidoOpen(7, 5, 23.5 * 3600)).toBe(false);
  });

  it('lidoOpen o víkendu otevírá v 11:00 a neplatný den nebo čas nikdy neotevře', () => {
    expect(lidoOpen(7, 6, 11 * 3600)).toBe(true);
    expect(lidoOpen(7, 0, 11 * 3600)).toBe(true);
    expect(lidoOpen(7, 0, 22 * 3600)).toBe(false);
    expect(lidoOpen(7, 7, 14 * 3600)).toBe(false);
    expect(lidoOpen(7, -1, 14 * 3600)).toBe(false);
    expect(lidoOpen(7, 3, Number.NaN)).toBe(false);
    expect(lidoOpen(6, 3, 12 * 3600)).toBe(true);
    expect(lidoOpen(9, 3, 12 * 3600)).toBe(true);
  });

  it('diveBoardHeight mezi pantem a rampou drží palubu a v rampě interpoluje do paty', () => {
    const deck = 1.12, foot = 2.2;
    expect(diveBoardHeight(0, DIVE_BOARD.hinge + 0.3, deck, foot, 0.05)).toBe(deck);
    const mid = (DIVE_BOARD.rampTop + DIVE_BOARD.rampFoot) / 2;
    expect(diveBoardHeight(0, mid, deck, foot)).toBeCloseTo((deck + foot) / 2, 12);
    expect(diveBoardHeight(-DIVE_BOARD.halfWidth, DIVE_BOARD.rampTop, deck, foot)).toBe(deck);
    expect(diveBoardHeight(0, DIVE_BOARD.tip - 0.01, deck, foot)).toBeUndefined();
  });

  it('diveSpinRate vrací přesné sazby a skrčení má přednost před pikou', () => {
    expect(diveSpinRate(true, false, false, false)).toBeCloseTo(3.3, 12);
    expect(diveSpinRate(true, false, true, false)).toBeCloseTo(7.6, 12);
    expect(diveSpinRate(true, false, false, true)).toBeCloseTo(5.2, 12);
    expect(diveSpinRate(true, false, true, true)).toBeCloseTo(7.6, 12);
    expect(diveSpinRate(false, true, false, false)).toBeCloseTo(-3.3, 12);
    expect(diveSpinRate(false, false, true, true)).toBe(0);
  });

  it('assessDive bez rotace odměňuje kolmý dopad, ale rotace pod čtvrtinou otáčky má pevných 55 bodů složky', () => {
    const result = assessDive(0, -3, 0, 0);
    // Úhel 0, energie 4,5: 100×0,5 + 55×0,3 + 86,5×0,2 = 83,8 -> 84.
    expect(result.score).toBe(84);
    expect(result.rotations).toBe(0);
    expect(result.clean).toBe(true);
  });

  it('assessDive půl otáčkou rotaci zneplatní a NaN rotace se tváří jako žádná', () => {
    const half = assessDive(0, -3, 0, Math.PI);
    expect(half.rotations).toBeCloseTo(0.5, 12);
    expect(half.clean).toBe(false);
    expect(half.score).toBeLessThan(assessDive(0, -3, 0, 0).score);
    const nan = assessDive(0, -3, 0, Number.NaN);
    expect(nan.rotations).toBe(0);
    expect(nan.score).toBe(assessDive(0, -3, 0, 0).score);
  });
});
