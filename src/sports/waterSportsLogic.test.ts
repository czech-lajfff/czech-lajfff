import { describe, expect, it } from 'vitest';
import { assessDive, DIVE_BOARD, diveBoardHeight, diveSpinRate, lidoOpen, swimmerSpeed, swimmerStamina, SWIM_OPPONENTS } from './waterSportsLogic';

describe('logika vodních sportů', () => {
  it('soupeři mají obecná tempa kondičního plavání a ve studené vodě postupně zpomalí', () => {
    expect(SWIM_OPPONENTS).toHaveLength(3);
    const speeds = SWIM_OPPONENTS.map((o) => swimmerSpeed(o.fitness, 1, 0));
    expect(speeds[0]).toBeGreaterThanOrEqual(0.58);
    expect(speeds[2]).toBeLessThan(1.0);
    expect(speeds[0]).toBeLessThan(speeds[1]);
    expect(speeds[1]).toBeLessThan(speeds[2]);
    expect(swimmerStamina(SWIM_OPPONENTS[0].fitness, 1, 30)).toBeLessThan(1);
    expect(swimmerStamina(SWIM_OPPONENTS[2].fitness, 1, 30)).toBeGreaterThan(swimmerStamina(SWIM_OPPONENTS[0].fitness, 1, 30));
  });

  it('drift proudem se přičítá k rychlosti a výrazný proud proti směru ji neobrátí', () => {
    expect(swimmerSpeed(0, 1, 0.3)).toBeCloseTo(swimmerSpeed(0, 1, 0) + 0.3);
    expect(swimmerSpeed(0, 1, -0.5)).toBeGreaterThan(0);
  });

  it('nabídku omezuje na zveřejněnou sezonu a provozní hodiny plovárny', () => {
    expect(lidoOpen(6, 1, 12 * 3600)).toBe(true);
    expect(lidoOpen(9, 0, 21.5 * 3600)).toBe(true);
    expect(lidoOpen(5, 6, 14 * 3600)).toBe(false);
    expect(lidoOpen(10, 6, 14 * 3600)).toBe(false);
    expect(lidoOpen(7, 1, 11 * 3600 + 59)).toBe(false);
    expect(lidoOpen(7, 1, 22 * 3600)).toBe(false);
  });

  it('návaznost prkna, paluby a rampy používá stejnou výšku na hranách', () => {
    const b = DIVE_BOARD, deck = 1.12, foot = 2.2;
    expect(diveBoardHeight(0, b.tip, deck, foot, 0.05)).toBeCloseTo(deck + (b.tip - b.hinge) * 0.05);
    expect(diveBoardHeight(0, b.hinge, deck, foot, 0.05)).toBe(deck);
    expect(diveBoardHeight(b.halfWidth, b.rampTop, deck, foot)).toBe(deck);
    expect(diveBoardHeight(0, b.rampFoot, deck, foot)).toBeCloseTo(foot);
    expect(diveBoardHeight(b.halfWidth + 0.01, 0, deck, foot)).toBeUndefined();
    expect(diveBoardHeight(0, b.rampFoot + 0.01, deck, foot)).toBeUndefined();
  });

  it('salto se spustí drženým W/S; schylmo zrychlí rotaci a protisměrný vstup ji zruší', () => {
    expect(diveSpinRate(true, false, false, false)).toBeGreaterThan(0);
    expect(diveSpinRate(false, true, true, false)).toBeLessThan(-7);
    expect(diveSpinRate(true, false, false, true)).toBeGreaterThan(diveSpinRate(true, false, false, false));
    expect(diveSpinRate(true, true, true, true)).toBe(0);
  });

  it('známka roste s kolmým čistým dopadem a rotací; šplouchnutí odpovídá energii', () => {
    const clean = assessDive(0, -3, 0, Math.PI * 2);
    const messy = assessDive(5, -1, 0, Math.PI);
    const energetic = assessDive(0, -7, 0, Math.PI * 2);
    expect(clean.clean).toBe(true);
    expect(clean.score).toBeGreaterThan(messy.score);
    expect(clean.impactAngleDeg).toBe(0);
    expect(energetic.splashEnergy).toBeGreaterThan(clean.splashEnergy);
    expect(energetic.splashRadius).toBeGreaterThan(clean.splashRadius);
  });
});
