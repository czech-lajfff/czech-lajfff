import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

export function createStageRunner(run: Generator<void, void>, count: number, halves: boolean) {
  let part = 0;
  // Po výjimce je generátor uzavřený. Jeho další done by mohlo vypadat
  // jako úspěšný konec posledního dílu, proto zachováme první chybu.
  let failure: { error: unknown } | undefined;
  function guarded<T extends unknown[]>(step: (...args: T) => void) {
    return (...args: T) => {
      if (failure) throw failure.error;
      try {
        step(...args);
      } catch (error) {
        failure = { error };
        throw error;
      }
    };
  }

  const prepare = guarded((i: number) => {
    if (run.next().done) throw new Error(`Chybí krok přípravy ${i + 1}`);
  });
  const firstHalf = guarded(() => {
    if (run.next().done) throw new Error('Chybí druhá polovina dílu');
  });
  const finish = guarded((end: number) => {
    expect(part).toBeLessThan(end);
    while (part < end) {
      const result = run.next();
      part++;
      expect(result.done).toBe(part === count);
      if (halves && part < end) firstHalf();
    }
  });
  return { prepare, firstHalf, finish };
}

/** Jediný průběh rozdělený v místech yield. Mezi díly zůstává stav simulace
 * i součty. Při výběru samotného pozdějšího dílu proběhnou i předchozí kroky. */
export function inStages(name: string, count: number, simulate: () => Generator<void, void>, { setupSteps = 0, halves = false }: { setupSteps?: number; halves?: boolean } = {}) {
  describe.sequential(name, () => {
    const run = createStageRunner(simulate(), count, halves);
    for (let i = 0; i < setupSteps; i++) beforeAll(() => run.prepare(i), 5000);
    if (halves) beforeEach(run.firstHalf, 5000);
    it.each(Array.from({ length: count }, (_, i) => i + 1))('díl %i', end => run.finish(end));
  });
}
