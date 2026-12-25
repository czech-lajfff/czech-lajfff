import { describe, it, expect } from 'vitest';
import river from '../../public/data/river.json';
import { avoidHull, weirLength } from '../../src/city/waterfowl';
describe('Úhyb vodních ptáků', () => {
  const boat = { x: 2, z: -7 };
  it('neposune vzdáleného ptáka a blízkého vytlačí od středu trupu', () => {
    const far = { x: 2, z: 8 }, near = { x: 5, z: -7 };
    avoidHull(far, boat, 0, -1); avoidHull(near, boat, 0, -1);
    expect(far).toEqual({ x: 2, z: 8 }); expect(near).toEqual({ x: 11, z: -7 });
  });
  it('při shodě středů zamíří napříč proudem', () => {
    const p = { ...boat }; avoidHull(p, boat, 0, -1);
    expect(p).toEqual({ x: -7, z: -7 });
  });
});
describe('Kormoráni na jezech', () => {
  it('vynechají jen krátký jez Čertovky v úzkém korytě', () => {
    const names = [...new Set(river.cuts.filter((c) => c.kind === 'weir').map((c) => c.name))];
    expect(names.length).toBeGreaterThan(4);
    expect(names.filter((n) => weirLength(river.cuts, n) < 45)).toEqual(['Čertovka (jez u Velkopřevorského mlýna)']);
  });
});
