import { describe, expect, it } from 'vitest';
import { recommend } from '../../src/benchmark/recommend';
import { summarize } from '../../src/benchmark/stats';

const run = (ms: number, cpu = 5) => summarize({ raf: Array(300).fill(ms), cpu: Array(300).fill(cpu), gpu: [] });

describe('doporučení po průletu', () => {
  it('pomalé a softwarové zařízení dostane Výkon', () => {
    expect(recommend(run(33), true, false)).toBe('performance');
    expect(recommend(run(16.7), true, true)).toBe('performance');
  });
  it('časté zadrhávání dostane Výkon i při dobrém průměru', () => {
    expect(recommend(summarize({ raf: [...Array(290).fill(16.7), ...Array(10).fill(80)], cpu: [5], gpu: [] }), true, false)).toBe('performance');
  });
  it('Ultra jen silnému zařízení s rezervou', () => {
    expect(recommend(run(16.7), true, false)).toBe('ultra');
    expect(recommend(run(16.7), false, false)).toBe('high');
    expect(recommend(run(16.7, 14), true, false)).toBe('high');
    expect(recommend(run(20), true, false)).toBe('high');
  });
});
