import { describe, expect, it } from 'vitest';
import { createStageRunner } from '../lib/inStages';

for (const halves of [false, true]) describe(halves ? 'díly po polovinách' : 'celé díly', () => {
  const failed = new Error('chyba simulace');

  it('při výběru jen posledního dílu projde předchozí kroky a při opakování zachová chybu', () => {
    const steps: number[] = [];
    function* simulate() {
      yield;
      if (halves) yield;
      steps.push(1);
      yield;
      if (halves) yield;
      steps.push(2);
      throw failed;
    }
    const run = createStageRunner(simulate(), 2, halves);
    run.prepare(0);
    const last = () => {
      if (halves) run.firstHalf();
      run.finish(2);
    };
    expect(last).toThrow(failed);
    expect(last).toThrow(failed);
    expect(steps).toEqual([1, 2]);
  });

  it('chybu uprostřed přípravy zopakuje i při přechodu na další díl', () => {
    function* simulate() {
      yield;
      throw failed;
    }
    const run = createStageRunner(simulate(), 2, halves);
    run.prepare(0);
    expect(() => run.prepare(1)).toThrow(failed);
    expect(() => run.prepare(1)).toThrow(failed);
    if (halves) expect(run.firstHalf).toThrow(failed);
    expect(() => run.finish(2)).toThrow(failed);
  });

  it('při samostatném výběru druhého dílu dokončí oba díly právě jednou', () => {
    const steps: number[] = [];
    function* simulate() {
      if (halves) yield;
      steps.push(1);
      yield;
      if (halves) yield;
      steps.push(2);
    }
    const run = createStageRunner(simulate(), 2, halves);
    if (halves) run.firstHalf();
    run.finish(2);
    expect(steps).toEqual([1, 2]);
  });

  it('odmítne předčasný konec přípravy', () => {
    const run = createStageRunner((function* () {})(), 1, halves);
    expect(() => run.prepare(0)).toThrow('Chybí krok přípravy 1');
    expect(() => run.finish(1)).toThrow('Chybí krok přípravy 1');
  });
});
