import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import {
  DWELL,
  drive,
  shouldHoldTramDoors,
  TRAM_HOLD_DIST,
  TRAM_HOLD_EXTRA_SECONDS,
  TRAM_HOLD_MAX_SECONDS,
} from '../../src/transit/transitMotion';
import { TransitSpacing, type Spaced } from '../../src/transit/transitSpacing';

describe('shouldHoldTramDoors', () => {
  const base = {
    kind: 'tram' as const,
    dwell: 2.5,
    heldThisStop: false,
    riding: false,
    playerOnFoot: true,
    playerDist: 10,
    standingOrApproaching: true,
    blockedBehind: false,
  };

  it('podrží dveře jednou pro pěšího hráče do 15 m od označníku', () => {
    expect(DWELL.tram + TRAM_HOLD_EXTRA_SECONDS).toBe(TRAM_HOLD_MAX_SECONDS);
    expect(shouldHoldTramDoors(base)).toBe(true);
    expect(shouldHoldTramDoors({ ...base, playerDist: TRAM_HOLD_DIST })).toBe(true);
    expect(shouldHoldTramDoors({ ...base, playerDist: TRAM_HOLD_DIST + 0.1 })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, standingOrApproaching: false })).toBe(false);
  });

  it('nepodrží dveře opakovaně, s hráčem uvnitř, mimo tramvaj ani při čekajícím voze', () => {
    expect(shouldHoldTramDoors({ ...base, heldThisStop: true })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, riding: true })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, playerOnFoot: false })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, kind: 'bus' })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, blockedBehind: true })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, dwell: 3.1 })).toBe(false);
    expect(shouldHoldTramDoors({ ...base, dwell: 0 })).toBe(false);
  });
});

describe('provoz dvou tramvají za sebou při čekajícím hráči', () => {
  it('při stání hráče na zastávce pět minut obě tramvaje odjedou a nezaseknou se', () => {
    const track = new Polyline([0, 0, 1000, 0]);
    const stopS = [100];
    interface SimCar extends Spaced {
      id: string;
      line: { track: Polyline; stopS: number[] };
      next: number;
      stoppedAt: number;
      heldStop: boolean;
      heldExtra: number;
      departedCount: number;
    }
    const makeCar = (id: string, s: number): SimCar => ({
      id,
      kind: 'tram',
      line: { track, stopS },
      s,
      speed: 0,
      length: 30,
      dwell: 0,
      next: 0,
      stoppedAt: -1,
      heldStop: false,
      heldExtra: 0,
      departedCount: 0,
    });
    const first = makeCar('t1', 70);
    const second = makeCar('t2', 30);
    const cars = [first, second];
    const spacing = new TransitSpacing<SimCar>();
    spacing.add(first);
    spacing.add(second);

    const dt = 0.2;
    let firstMaxDwellSeen = 0;
    for (let t = 0; t < 300; t += dt) {
      for (const car of cars) {
        if (car.dwell > 0) {
          if (car.heldExtra > 0 && spacing.holding(car)) {
            car.dwell = Math.max(0, car.dwell - car.heldExtra);
            car.heldExtra = 0;
          } else if (shouldHoldTramDoors({
            kind: car.kind,
            dwell: car.dwell,
            heldThisStop: car.heldStop,
            riding: false,
            playerOnFoot: true,
            playerDist: 5,
            standingOrApproaching: true,
            blockedBehind: spacing.holding(car),
          })) {
            car.dwell += TRAM_HOLD_EXTRA_SECONDS;
            car.heldStop = true;
            car.heldExtra = TRAM_HOLD_EXTRA_SECONDS;
            firstMaxDwellSeen = Math.max(firstMaxDwellSeen, car.dwell);
          }
          if (car.heldExtra > 0) car.heldExtra = Math.max(0, car.heldExtra - dt);
          car.dwell -= dt;
          if (car.dwell <= 0) {
            car.stoppedAt = -1;
            car.heldStop = false;
            car.heldExtra = 0;
            car.departedCount++;
          }
        } else {
          const event = drive(car, dt, spacing.hold(car), spacing.queued(car));
          if (event === 'stop') {
            car.heldStop = false;
            car.heldExtra = 0;
          } else if (event === 'end') {
            car.s = 0;
            car.next = 0;
            car.speed = 0;
            spacing.remove(car);
            spacing.add(car);
          }
        }
      }
      spacing.update(dt);
    }

    expect(first.departedCount).toBeGreaterThanOrEqual(2);
    expect(second.departedCount).toBeGreaterThanOrEqual(2);
    expect(firstMaxDwellSeen).toBeLessThanOrEqual(TRAM_HOLD_MAX_SECONDS);
  });
});
