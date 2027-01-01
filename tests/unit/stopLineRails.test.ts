import { describe, expect, it } from 'vitest';
import { paintRuns } from '../../src/roads/roadGeometry';

describe('stopčára před pásem trati', () => {
  it('nevede přes koleje a krátké zbytky se nekreslí', () => {
    // čára 8 m: pás trati zabírá 1,55–4,45 m a za ním zbývá 0,5 m před dalším pásem
    const runs = paintRuns(8, (s) => !(s > 1.55 && s < 4.45) && !(s > 4.95 && s < 7.8));
    expect(runs).toHaveLength(1);
    expect(runs[0][0]).toBe(0);
    expect(runs[0][1]).toBeCloseTo(1.55, 1);
  });
  it('bez kolejí zůstane čára celá', () => {
    expect(paintRuns(3.2, () => true)).toEqual([[0, 3.2]]);
  });
});
