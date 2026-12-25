import { describe, it, expect } from 'vitest';
import { binEmptied, binLiftAngle, binLidAngle, binLiftPose, BIN_LIFT_SECONDS, BIN_LOWER_SECONDS, BIN_TIP_SECONDS, collectionKind, wasteRoute, hourlyPay, reviewWasteShift, tramBlockedByWasteTruck, SHIFT_SECONDS } from '../../src/activities/wasteLogic';

describe('svoz', () => {
  it('papír třikrát týdně, sklo jednou za čtyři týdny', () => {
    const calendar = Array.from({ length: 28 }, (_, i) => collectionKind(i + 4)); // 5. 1. 1970, pondělí
    expect(calendar.filter((k) => k === 'paper')).toHaveLength(12);
    expect(calendar.filter((k) => k === 'glass')).toHaveLength(1);
    expect(calendar.slice(0, 3)).toEqual(['paper', 'plastic', 'paper']);
  });
  it('vynechá nedosažitelná a duplicitní stanoviště, rozhoduje dosažitelnost po silnici', () => {
    const sites = [1, 2, 2, 3].map((x) => ({ x, z: 0, id: String(x), drive: { x, z: 0 } }));
    expect(wasteRoute({ x: 0, z: 0 }, sites, 3, (_, b) => [0, 50, 5, Infinity][b.x]).map((s) => s.id)).toEqual([
      '2',
      '1',
    ]);
  });
  it('mzda odpovídá odpracovanému času a nepřekročí délku směny', () => {
    expect(hourlyPay(1800)).toBe(70);
    expect(hourlyPay(10 * 3600)).toBe(1260);
  });
  it('hodnotí všechny skutečně nesplněné podmínky směny a nepustí hodnocení pod jednu hvězdu', () => {
    expect(reviewWasteShift({ planned: 4, emptied: 3, returned: 2, tramBlockedSeconds: 2.4, reversingScratches: 1,
      elapsedSeconds: 600, deadlineSeconds: SHIFT_SECONDS })).toMatchObject({ missed: 1, unreturned: 1, onTime: true, stars: 1 });
    expect(reviewWasteShift({ planned: 2, emptied: 5, returned: -1, tramBlockedSeconds: -2, reversingScratches: NaN,
      elapsedSeconds: SHIFT_SECONDS, deadlineSeconds: SHIFT_SECONDS })).toMatchObject({ emptied: 2, returned: 0, missed: 0,
      unreturned: 2, tramBlockedSeconds: 0, reversingScratches: 0, onTime: false, stars: 2 });
    expect(reviewWasteShift({ planned: 1, emptied: 1, returned: 1, tramBlockedSeconds: 0, reversingScratches: 0,
      elapsedSeconds: SHIFT_SECONDS - 1, deadlineSeconds: SHIFT_SECONDS }).stars).toBe(5);
  });
  it('blokovanou tramvaj pozná jen při skutečném překryvu se stojícím svozovým vozem', () => {
    const truck = { x: 0, z: 0, heading: 0, length: 8.2, width: 2.5 };
    expect(tramBlockedByWasteTruck(truck, [{ ...truck, x: 0, z: 5, kind: 'tram', speed: 0, length: 30, width: 2.45 }], 0)).toBe(true);
    expect(tramBlockedByWasteTruck({ ...truck, y: 0 }, [{ ...truck, y: 6, x: 0, z: 5, kind: 'tram', speed: 0, length: 30, width: 2.45 }], 0)).toBe(false);
    expect(tramBlockedByWasteTruck(truck, [{ ...truck, x: 0, z: 5, kind: 'tram', speed: 0, dwell: 10, length: 30, width: 2.45 }], 0)).toBe(false);
    expect(tramBlockedByWasteTruck(truck, [{ ...truck, x: 30, z: 0, kind: 'tram', speed: 0, length: 30, width: 2.45 }], 0)).toBe(false);
    expect(tramBlockedByWasteTruck(truck, [{ ...truck, x: 0, z: 5, kind: 'tram', speed: 4, length: 30, width: 2.45 }], 0)).toBe(false);
    expect(tramBlockedByWasteTruck(truck, [{ ...truck, x: 0, z: 5, kind: 'tram', speed: 0, length: 30, width: 2.45 }], 1)).toBe(false);
  });
  it('víko se otevře až při zdvihu a zavře se po spuštění nádoby', () => {
    expect(binLidAngle(-1)).toBe(0);
    expect(binLidAngle(0.35)).toBe(0);
    expect(binLidAngle(1.4)).toBeGreaterThan(0.8);
    expect(binLidAngle(2.45)).toBe(1.9);
    expect(binLidAngle(Infinity)).toBe(0);
  });
  it('zdvih se zvedne, krátce podrží a před koncem cyklu se plynule spustí', () => {
    expect(binLiftAngle(-1)).toBe(0);
    expect(binLiftAngle(BIN_LIFT_SECONDS)).toBe(2.45);
    expect(binLiftAngle(BIN_LIFT_SECONDS + 1)).toBe(2.45);
    expect(binLiftAngle(BIN_TIP_SECONDS - BIN_LOWER_SECONDS / 2)).toBeCloseTo(1.225);
    expect(binLiftAngle(BIN_TIP_SECONDS)).toBe(0);
    expect(binLiftAngle(BIN_TIP_SECONDS + 1)).toBe(0);
    expect(binLiftAngle(NaN)).toBe(0);
  });
  it('ťuknutí ani samotný zdvih nádobu nevysype', () => {
    expect(binEmptied(0)).toBe(false);
    expect(binEmptied(BIN_LIFT_SECONDS)).toBe(false);
    expect(binEmptied(BIN_TIP_SECONDS - BIN_LOWER_SECONDS)).toBe(true);
  });
  it('udrží všechny úhly spojité po 1/60 s při dokončení i přerušení', () => {
    const step = 1 / 60;
    const maxStep = 0.02;
    const expectSmooth = (before: ReturnType<typeof binLiftPose>, after: ReturnType<typeof binLiftPose>) => {
      expect(Math.abs(after.binAngle - before.binAngle)).toBeLessThanOrEqual(maxStep);
      expect(Math.abs(after.crossbarAngle - before.crossbarAngle)).toBeLessThanOrEqual(maxStep);
      expect(Math.abs(after.lidAngle - before.lidAngle)).toBeLessThanOrEqual(maxStep);
    };

    let before = binLiftPose({ phase: 'cycle', elapsed: 0 });
    for (let frame = 1; frame <= BIN_TIP_SECONDS * 60; frame++) {
      const after = binLiftPose({ phase: 'cycle', elapsed: frame * step });
      expectSmooth(before, after);
      before = after;
    }
    expect(before).toEqual({ binAngle: 0, crossbarAngle: 0, lidAngle: 0 });

    const heldAt = 1.25;
    const startAngle = binLiftPose({ phase: 'cycle', elapsed: heldAt }).binAngle;
    const duration = BIN_LOWER_SECONDS * startAngle / 2.45;
    before = binLiftPose({ phase: 'lower', elapsed: 0, startAngle, emptied: false });
    expect(before.binAngle).toBe(startAngle);
    for (let frame = 1; frame <= Math.ceil(duration * 60); frame++) {
      const after = binLiftPose({ phase: 'lower', elapsed: Math.min(duration, frame * step), startAngle, emptied: false });
      expectSmooth(before, after);
      before = after;
    }
    expect(before).toEqual({ binAngle: 0, crossbarAngle: 0, lidAngle: 0 });
  });
});
