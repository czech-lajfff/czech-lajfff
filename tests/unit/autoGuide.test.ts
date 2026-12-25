import { describe, expect, it } from 'vitest';
import { along, runLoop, steer, tripGoal } from '../../src/auto/autoGuide';
import type { Trip } from '../../src/auto/autoTravel';

const trip: Pick<Trip, 'legs'> = { legs: [
  { mode: 'walk', ms: 100_000, meters: 140, points: [0, 0, 140, 0] },
  { mode: 'tram', ms: 300_000, waitMs: 60_000, line: '9', from: 'A', to: 'B', route: 'L9', dir: 0, fromStop: 'a', toStop: 'b', points: [140, 0, 2000, 0] },
  { mode: 'walk', ms: 50_000, meters: 70, points: [2000, 0, 2000, 70] },
] };

describe('vedení postavy podle plánu', () => {
  it('jde, čeká na zastávce, jede a dojde k cíli podle stejných časů jako plán', () => {
    const at = (s: number) => tripGoal(trip, s * 1000, { x: 0, z: 0 });
    expect(at(50)).toMatchObject({ kind: 'walk', at: { x: 70, z: 0 } });
    expect(at(120)).toMatchObject({ kind: 'wait', at: { x: 140, z: 0 } });
    expect(at(200)).toMatchObject({ kind: 'ride', index: 1, leg: { line: '9' } });
    expect(at(485)).toMatchObject({ kind: 'walk', at: { x: 2000, z: 35 } });
    expect(at(9999)).toMatchObject({ kind: 'stay', at: { x: 2000, z: 70 } });
  });

  it('postava na svém místě jde tempem plánu, opožděná přidá a u cíle stojí', () => {
    const goal = tripGoal(trip, 50_000, { x: 0, z: 0 });
    expect(steer({ x: 70, z: 0 }, goal)).toEqual({ yaw: Math.PI / 2, pace: expect.closeTo(1.4, 5) });
    expect(steer({ x: 66, z: 0 }, goal).pace).toBeCloseTo(3.4, 5);
    expect(steer({ x: 0, z: 0 }, goal).pace).toBe(3.6);
    expect(steer({ x: 2000, z: 70.2 }, tripGoal(trip, 9_999_000, { x: 0, z: 0 })).pace).toBe(0);
  });

  it('běh vede tam a zpět a skončí, kde začal', () => {
    const loop = runLoop({ meters: 4000, points: [0, 0, 1000, 0, 4000, 0] }, 5400, 2_100_000)!, { points } = loop.legs[0];
    expect(points).toEqual([0, 0, 1000, 0, 2700, 0, 1000, 0, 0, 0]);
    expect(along(points, 0.5)).toEqual({ x: 2700, z: 0 });
    expect(runLoop(null, 5400, 1)).toBeNull();
  });
});
