import { describe, expect, it } from 'vitest';
import { rateIntersectionFlow } from './policeIntersectionLogic';

describe('junction-control rating', () => {
  it('rewards throughput with little waiting', () => {
    const result = rateIntersectionFlow({ passages: 12, waitingSeconds: 6, elapsedSeconds: 60, conflicts: 0 });
    expect(result.averageWait).toBe(0.5);
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.stars).toBe(5);
  });

  it('reduces flow rating for a long queue even without a collision', () => {
    const smooth = rateIntersectionFlow({ passages: 8, waitingSeconds: 8, elapsedSeconds: 60, conflicts: 0 });
    const held = rateIntersectionFlow({ passages: 8, waitingSeconds: 120, elapsedSeconds: 60, conflicts: 0 });
    expect(held.score).toBeLessThan(smooth.score);
  });

  it('penalises a conflict more than delay and does not reward zero flow', () => {
    const noFlow = rateIntersectionFlow({ passages: 0, waitingSeconds: 0, elapsedSeconds: 60, conflicts: 0 });
    const collision = rateIntersectionFlow({ passages: 12, waitingSeconds: 0, elapsedSeconds: 60, conflicts: 1 });
    expect(noFlow.score).toBeLessThan(60);
    expect(collision.score).toBeLessThan(70);
    expect(collision.stars).toBeLessThanOrEqual(3);
  });
});
