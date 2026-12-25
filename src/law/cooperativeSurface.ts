import type { Collision } from '../world/Collision';
import type { LocalWalkSurface } from './localWalkSearch';

/** Resumes collision checks between frames and caches results for one graph version. */
export class CooperativeWalkSurface implements LocalWalkSurface {
  private readonly cache = new Map<string, boolean>();
  private readonly checks = new Map<string, Generator<'query' | 'inside' | 'cell' | 'segment', boolean>>();
  private readonly phases = new Map<string, string>();
  private deadline = 0;

  constructor(private readonly collision: Collision, private readonly onStep?: (elapsed: number, phase: string) => void) {}
  setDeadline(deadline: number): void { this.deadline = deadline; }
  groundAt(x: number, z: number, hint: number) { return this.collision.groundAt(x, z, hint); }
  clearAt(x: number, z: number, y: number): boolean | undefined {
    const key = `${x},${z},${y}`, cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    let check = this.checks.get(key);
    if (!check) { check = this.collision.walkClearSteps(x, z, 0.3, y); this.checks.set(key, check); }
    while (performance.now() < this.deadline) {
      const start = this.onStep ? performance.now() : 0;
      const step = check.next();
      if (this.onStep) this.onStep(performance.now() - start, this.phases.get(key) ?? 'start');
      if (step.done) { this.checks.delete(key); this.phases.delete(key); this.cache.set(key, step.value); return step.value; }
      if (this.onStep) this.phases.set(key, step.value);
    }
    return undefined;
  }
}
