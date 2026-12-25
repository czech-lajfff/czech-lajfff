import { describe, expect, it } from 'vitest';
// @ts-expect-error — samostatná offline sonda bez deklarací TypeScriptu
import { inspectSeam, splitSurface } from '../../tools/ipr-3d/fragment-seams.mjs';

// Stan. Severní deska končí na řezu, čtyři jižní se stýkají
// ve špici. Vadu vkládáme úmyslně, nepředepisujeme ji fitIprRoof.
const a = [-2, 5, 0], b = [2, 5, 0], c = [2, 5, 4], d = [-2, 5, 4];
const p = [0, 7, 2], q = [0, 3, -2];
const footprint = [[[[0, -2], [2, 0], [2, 4], [-2, 4], [-2, 0], [0, -2]]]];
const north = [[q, a, b]];
const south = (peak = p) => [[a, peak, b], [b, p, c], [c, p, d], [d, p, a]];
const audit = (n: number[][][], s: number[][][]) => inspectSeam(n, s, footprint, 0);

describe('Společný řez krytinou', () => {
  it('rozdělí i desku procházející hranicí a spáru ověří v obou směrech LOD', () => {
    const near = splitSurface([[q, a, p], [q, p, b], ...south().slice(1)], 0);
    const far = [north, south()];
    for (const [n] of [near, far]) for (const [, s] of [near, far]) {
      const r = audit(n, s);
      expect(r).toMatchObject({ area: 20, overlap: 0, missing: 0, outside: 0, defects: [] });
      expect(r.boundary.reduce((sum: number, e: { length: number }) => sum + e.length, 0)).toBeCloseTo(4);
      expect(r.rays.flat()).toHaveLength(r.boundary.length * 2);
      expect(r.rays.flat()).not.toContain(null);
    }
  });

  it('odhalí obě otevřené hrany u špice i při shodě celého řezu a ploch', () => {
    const r = audit(north, south([0, 7.06, 2]));
    expect(r).toMatchObject({ missing: 0, overlap: 0, boundary: [{ state: 'shoda' }] });
    expect(r.openArea).toBeCloseTo(2 * Math.SQRT2 * 0.06, 5);
    expect(r.defects).toHaveLength(2);
    for (const gap of r.defects) {
      expect(gap).toMatchObject({ state: 'otevřený', clear: true });
      expect(Math.max(gap.from.open, gap.to.open)).toBeCloseTo(0.06, 5);
    }
  });

  it('změří i vnitřní lom proti nedělené hraně se stejnými konci', () => {
    const top = [0, 5, -2];
    const [n] = splitSurface([[top, a, p], [top, p, b]], 0);
    const r = audit(n, south());
    expect(r.openArea).toBeCloseTo(2);
    expect(r.defects).toHaveLength(2);
    expect(r.boundary.some((b: { state: string }) => b.state === 'otevřený')).toBe(true);
  });

  it('nezamění odnačtení, dvojí plochu ani výškový schod za shodu', () => {
    expect(audit([], south())).toMatchObject({ missing: 4, boundary: [] });
    expect(audit(north, [])).toMatchObject({ missing: 16, boundary: [] });
    expect(audit([...north, ...north], south())).toMatchObject({ missing: 0, overlap: 4 });
    const raised = north.map(t => t.map(([x, y, z]) => [x, y + 0.1, z]));
    expect(audit(raised, south()).boundary).toMatchObject([{ state: 'otevřený' }]);
  });
});
