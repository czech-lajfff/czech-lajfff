import { describe, expect, it } from 'vitest';
import { avoidPoint, catchUpSpeed, stepFollower, statuePathPose, transitionHeight } from '../../src/modes/manifestationLogic';

describe('God-mode manifestation movement', () => {
  it('moves slowly towards a target, stops at its personal-space radius and faces the path', () => {
    const first = stepFollower({ x: 0, z: 0, heading: 0 }, { x: 0, z: 10 }, 0.5, 2, 4);
    expect(first).toMatchObject({ x: 0, z: 2, heading: 0, walking: true });
    expect(first.distance).toBeCloseTo(8);
    const last = stepFollower({ x: first.x, z: first.z, heading: first.heading }, { x: 0, z: 10 }, 0.5, 2, 30);
    expect(last.z).toBeCloseTo(8);
    expect(last.walking).toBe(true);
    expect(stepFollower(last, { x: 0, z: 10 }, 0.5, 2, 1).walking).toBe(false);
  });

  it('does not move for a negative time step or when already inside the stop radius', () => {
    expect(stepFollower({ x: 1, z: 2, heading: 0.3 }, { x: 1, z: 2 }, 3, 0, 1).walking).toBe(false);
    expect(stepFollower({ x: 0, z: 0, heading: 0.3 }, { x: 0, z: 5 }, 3, 2, -1))
      .toEqual({ x: 0, z: 0, heading: 0.3, distance: 5, walking: false });
  });

  it('eases a statue down and up over fixed durations', () => {
    expect(transitionHeight(3, 0, 0, 2)).toEqual({ y: 3, done: false });
    expect(transitionHeight(3, 0, 1, 2).y).toBeCloseTo(1.5);
    expect(transitionHeight(3, 0, 3, 2)).toEqual({ y: 0, done: true });
    expect(transitionHeight(0, 3, 0, 0)).toEqual({ y: 3, done: true });
  });

  it('keeps a slow pace nearby and accelerates only as far as a brisk 3 m/s', () => {
    expect(catchUpSpeed(0, 0.48)).toBe(0.48);
    expect(catchUpSpeed(8, 0.95)).toBe(0.95);
    expect(catchUpSpeed(24, 0.48)).toBeGreaterThan(0.48);
    expect(catchUpSpeed(500, 0.48)).toBe(3);
    expect(catchUpSpeed(500, 0.95)).toBe(3);
    for (let d = 0; d <= 500; d += 1) expect(catchUpSpeed(d, 0.48)).toBeLessThanOrEqual(3);
  });

  it('steps off the pedestal before descending, then returns along the reversed arc', () => {
    const top = 3, deck = 0, halfDepth = 1, front = 1.86, arc = 0.82;
    const start = statuePathPose(0, top, deck, front, arc);
    expect(start).toEqual({ forward: 0, y: top });
    expect(statuePathPose(0.32, top, deck, front, arc)).toEqual({ forward: front, y: top });
    const descent = Array.from({ length: 101 }, (_, i) => statuePathPose(i / 100, top, deck, front, arc));
    for (let i = 0; i <= 100; i++) {
      const down = descent[i], up = statuePathPose(1 - i / 100, top, deck, front, arc);
      if (down.y < top - 1e-8) expect(down.forward).toBeGreaterThan(halfDepth);
      if (up.y < top - 1e-8) expect(up.forward).toBeGreaterThan(halfDepth);
      expect(up.forward).toBeCloseTo(descent[100 - i].forward);
      expect(up.y).toBeCloseTo(descent[100 - i].y);
    }
    const end = statuePathPose(1, top, deck, front, arc);
    expect(end.forward).toBeCloseTo(front + arc);
    expect(end.y).toBeCloseTo(deck);
  });

  it('keeps walkers outside the soft clearance area without moving distant walkers', () => {
    const obstacle = { x: 0, z: 0, radius: 2 };
    expect(avoidPoint({ x: 4, z: 0 }, obstacle, 1)).toEqual({ x: 4, z: 0, distance: 4 });
    const near = avoidPoint({ x: 1, z: 0 }, obstacle, 1);
    expect(Math.hypot(near.x, near.z)).toBeCloseTo(3);
    const coincident = avoidPoint({ x: 0, z: 0 }, obstacle, 1);
    expect(Number.isFinite(coincident.x) && Number.isFinite(coincident.z)).toBe(true);
  });

});
