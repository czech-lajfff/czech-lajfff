import { describe, expect, it } from 'vitest';
import {
  advanceStroke, PADDLE_SPEEDS, paddleboardBalance, paddleboardNorthBoundary, rentalAvailability, rentalInSeason,
  strokeMotion, strokePower, SUP_FALL_THRESHOLD, SUP_NORTH_LIMIT_Z, waterCraftVelocity, waterLevelBarrier,
  type RentalClock, type WaterConditions,
} from '../../src/vehicles/paddleCraftLogic';

const calm: WaterConditions = { wind: 1, rain: 0, snow: 0 };
const clock = (month: number, weekday: number, hour: number, minute = 0): RentalClock => ({ month, weekday, hour, minute });

describe('watercraft rental facts', () => {
  it('uses the published Žluté lázně season, weekday and evening windows, and hourly prices', () => {
    expect(rentalAvailability('yellow-baths', clock(5, 3, 9), calm)).toMatchObject({ open: true, rate: 250, closesAt: 17 * 3600 });
    expect(rentalAvailability('yellow-baths', clock(9, 5, 17), calm)).toMatchObject({ open: true, rate: 350, closesAt: 22 * 3600 });
    expect(rentalAvailability('yellow-baths', clock(7, 0, 12), calm)).toMatchObject({ open: false, reason: 'hours' });
    expect(rentalAvailability('yellow-baths', clock(4, 3, 12), calm)).toMatchObject({ open: false, reason: 'season' });
    expect(rentalAvailability('yellow-baths', clock(7, 3, 16, 1), calm)).toMatchObject({ open: false, reason: 'hours' });
  });

  it('uses the Slovanka April–October, 11:00–23:00 and bad-weather closure', () => {
    expect(rentalAvailability('slovanka', clock(4, 0, 11), calm)).toMatchObject({ open: true, rate: 300, closesAt: 23 * 3600 });
    expect(rentalAvailability('slovanka', clock(11, 6, 12), calm)).toMatchObject({ open: false, reason: 'season' });
    expect(rentalAvailability('slovanka', clock(7, 2, 12), { ...calm, rain: 0.8 })).toMatchObject({ open: false, reason: 'weather' });
    expect(rentalAvailability('yellow-baths', clock(7, 2, 12), { ...calm, wind: 8 })).toMatchObject({ open: false, reason: 'weather' });
  });
});

describe('paddle and oar strokes', () => {
  it('advances a keyed stroke and alternates the SUP paddle after four strokes', () => {
    const next = advanceStroke({ phase: 0.95, count: 3, side: -1, active: true }, 0.2, true, 'paddleboard');
    expect(next).toMatchObject({ count: 4, side: 1, active: true });
    expect(next.phase).toBeCloseTo(0.95 + 0.2 / 1.7 - 1);
    expect(advanceStroke(next, 0.05, true, 'paddleboard', -1).side).toBe(-1);
    expect(advanceStroke(next, 0.05, false, 'paddleboard')).toMatchObject({ phase: 0, count: 4, active: false });
  });

  it('uses both rowboat oars straight ahead and records only the selected oar while turning', () => {
    const straight = advanceStroke({ phase: 0.2, count: 1, side: 0, active: true }, 0.05, true, 'rowboat', 0);
    expect(straight.side).toBe(0);
    expect(advanceStroke(straight, 0.05, true, 'rowboat', -1).side).toBe(-1);
    expect(advanceStroke(straight, 0.05, true, 'rowboat', 1).side).toBe(1);
  });

  it('places the blade and oars in catch, power, release and recovery phases', () => {
    expect(strokePower(0.05)).toBe(0);
    expect(strokePower(0.37)).toBeCloseTo(1);
    expect(strokePower(0.9)).toBe(0);
    expect(strokeMotion(0.37, true).bladeZ).toBeCloseTo(0.075);
    expect(strokeMotion(0.85, true).bladeLift).toBeGreaterThan(0);
    expect(strokeMotion(0, false).power).toBe(0);
  });
});

describe('small-craft balance and water movement', () => {
  it('is steadier on the knees and loses balance in strong wind or a boat wake', () => {
    const standing = paddleboardBalance(0, 3.5, 12, 0, 0, 0.5, false);
    const kneeling = paddleboardBalance(0, 3.5, 12, 0, 0, 0.5, true);
    expect(standing).toBe(1);
    expect(kneeling).toBe(0);
    expect(paddleboardBalance(0, 3, 2, 0, 0, 0.5, false)).toBe(0);
    expect(paddleboardBalance(0, 1.5, 2, 1, 0, 0.5, false)).toBeGreaterThan(0.7);
  });

  it('adds the same river current as the swimmer and wind drift from the boat model', () => {
    expect(waterCraftVelocity(1, 0, { x: 0, z: -1 }, { x: 1, z: 0 }, 8))
      .toEqual({ x: 0.25, z: 0.6 });
  });

  it('stops at a weir or lock instead of crossing between different water levels', () => {
    expect(waterLevelBarrier({ water: true, level: 1.2 }, { water: true, level: 0.6 })).toBe(true);
    expect(waterLevelBarrier({ water: true, level: 1.2 }, { water: true, level: 1.2 })).toBe(false);
    expect(waterLevelBarrier({ water: true, level: 1.2 }, { water: false, level: 0 })).toBe(true);
  });

  it('keeps a Žluté lázně paddleboard south of the published no-sailing span', () => {
    const blocked = paddleboardNorthBoundary('yellow-baths', SUP_NORTH_LIMIT_Z + 1, SUP_NORTH_LIMIT_Z - 1);
    expect(blocked).toMatchObject({ z: SUP_NORTH_LIMIT_Z + 1, blocked: true, warn: true });
    expect(paddleboardNorthBoundary('slovanka', SUP_NORTH_LIMIT_Z + 1, SUP_NORTH_LIMIT_Z - 1).blocked).toBe(false);
  });
});

describe('rental seasons', () => {
  it('Žluté lázně půjčují od května do září včetně obou krajních měsíců', () => {
    expect(rentalInSeason('yellow-baths', 5)).toBe(true);
    expect(rentalInSeason('yellow-baths', 9)).toBe(true);
    expect(rentalInSeason('yellow-baths', 7)).toBe(true);
    expect(rentalInSeason('yellow-baths', 4)).toBe(false);
    expect(rentalInSeason('yellow-baths', 10)).toBe(false);
  });

  it('Slovanka půjčuje od dubna do října včetně obou krajních měsíců', () => {
    expect(rentalInSeason('slovanka', 4)).toBe(true);
    expect(rentalInSeason('slovanka', 10)).toBe(true);
    expect(rentalInSeason('slovanka', 3)).toBe(false);
    expect(rentalInSeason('slovanka', 11)).toBe(false);
  });

  it('v dubnu a říjnu má sezónu jen Slovanka, v zimě ani jedno místo', () => {
    expect(rentalInSeason('slovanka', 4)).toBe(true);
    expect(rentalInSeason('yellow-baths', 4)).toBe(false);
    expect(rentalInSeason('slovanka', 10)).toBe(true);
    expect(rentalInSeason('yellow-baths', 10)).toBe(false);
    for (const month of [0, 1, 11]) {
      expect(rentalInSeason('slovanka', month)).toBe(false);
      expect(rentalInSeason('yellow-baths', month)).toBe(false);
    }
  });

  it('neplatný měsíc není v sezóně ani jednoho místa', () => {
    for (const month of [-1, 12, Number.NaN]) {
      expect(rentalInSeason('slovanka', month)).toBe(false);
      expect(rentalInSeason('yellow-baths', month)).toBe(false);
    }
  });

  it('PADDLE_SPEEDS drží očekávané hodnoty a práh pádu SUP je jedna', () => {
    expect(PADDLE_SPEEDS.paddleboard).toEqual({ maxSpeed: 1.2, acceleration: 1.5, strokeSeconds: 1.7 });
    expect(PADDLE_SPEEDS.rowboat).toEqual({ maxSpeed: 1.45, acceleration: 1.35, strokeSeconds: 2.7 });
    expect(PADDLE_SPEEDS.rowboat.maxSpeed).toBeGreaterThan(PADDLE_SPEEDS.paddleboard.maxSpeed);
    expect(PADDLE_SPEEDS.rowboat.acceleration).toBeLessThan(PADDLE_SPEEDS.paddleboard.acceleration);
    expect(SUP_FALL_THRESHOLD).toBe(1);
  });
});
