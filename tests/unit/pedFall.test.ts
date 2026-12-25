import { describe, expect, it } from 'vitest';
import {
  MAX_PED_RAGDOLLS, PED_DOWN_UNTIL, PED_FALL_SECONDS, PED_FALL_TOTAL,
  fallHeading, fallenPedestrianContact, pedestrianFallLean, pedestrianFallStage, pedestrianFallVelocity,
  playerImpactKnocksDown, vehicleImpactKnocksDown, vehicleTouchesPedestrian,
} from '../../src/city/pedFallLogic';

describe('pád chodce po střetu', () => {
  it('použije pád jen pro plný běh, rychlé kolo/koloběžku a pomalé auto', () => {
    expect(playerImpactKnocksDown(5.19)).toBe(false);
    expect(playerImpactKnocksDown(5.2)).toBe(true);
    expect(vehicleImpactKnocksDown(3.19, 0.95, 0.4)).toBe(false);
    expect(vehicleImpactKnocksDown(3.2, 0.95, 0.4)).toBe(true);
    expect(vehicleImpactKnocksDown(15 / 3.6, 2.2, 0.95)).toBe(true);
    expect(vehicleImpactKnocksDown(15 / 3.6 + 0.01, 2.2, 0.95)).toBe(false);
  });

  it('počítá skutečný kontakt podle otočené karoserie a výšky', () => {
    const car = { x: 0, y: 0, z: 0, fx: 1, fz: 0, speed: 3, halfLength: 2, halfWidth: 0.9 };
    expect(vehicleTouchesPedestrian({ x: 1.8, y: 0.7, z: 0 }, car)).toBe(true);
    expect(vehicleTouchesPedestrian({ x: 0, y: 0, z: 2 }, car)).toBe(false);
    expect(vehicleTouchesPedestrian({ x: 0, y: 2, z: 0 }, car)).toBe(false);
  });

  it('pád, ležení a vstávání mají pevnou a plynulou délku', () => {
    expect(pedestrianFallStage(0)).toBe('fall');
    expect(pedestrianFallStage(PED_FALL_SECONDS)).toBe('down');
    expect(pedestrianFallStage(PED_DOWN_UNTIL)).toBe('getup');
    expect(pedestrianFallStage(PED_FALL_TOTAL)).toBe('done');
    expect(pedestrianFallLean(0)).toBe(0);
    expect(pedestrianFallLean(PED_FALL_SECONDS / 2)).toBeCloseTo(0.5);
    expect(pedestrianFallLean(PED_DOWN_UNTIL)).toBeCloseTo(1);
    expect(pedestrianFallLean(PED_FALL_TOTAL)).toBe(0);
    expect(MAX_PED_RAGDOLLS).toBe(3);
  });

  it('brání průchodu přes trup, chodidla i konec kapsle', () => {
    expect(fallenPedestrianContact(0.2, 0.1, 0, 0, 1, 0, 0.55)).toEqual({ x: 0.2, z: 0.55, nx: 0, nz: 1 });
    expect(fallenPedestrianContact(-0.15, 0, 0, 0, 1, 0, 0.55)?.x).toBeCloseTo(-0.55);
    expect(fallenPedestrianContact(0.5, 0.9, 0, 0, 1, 0, 0.55)).toBeNull();
  });

  it('směr odrazu odpovídá nárazu, normalizuje se a má bezpečný limit', () => {
    expect(fallHeading(0, 1, 2)).toBeCloseTo(0);
    expect(fallHeading(0, 0, 2)).toBe(2);
    expect(pedestrianFallVelocity(0, 4, 6)).toEqual({ x: 0, y: 0.45, z: 2.16 });
    expect(Math.hypot(...Object.values(pedestrianFallVelocity(10, 0, 30)).filter((v) => v !== 0) as number[])).toBeLessThan(3.1);
  });
});
