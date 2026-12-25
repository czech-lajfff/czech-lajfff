import { describe, expect, it } from 'vitest';
import { ARCADE_T, arcadeBays, type ArcadeSpan } from '../../src/world/arcades';
import { ARCADE_WALL, ARCH_SEG, archRise } from '../../src/world/buildingGeometry';
import { arcadeTrim, nearArcades, TRIM_DIST, TRIM_SEG } from '../../src/world/ultra/arcadeTrim';

const ring = [0, 0, 12, 0, 12, 10, 0, 10], span: ArcadeSpan = { edge: 0, t0: 1, t1: 11, depth: 3 };
const house = (p = ring) => ({ rec: { id: 1, h: 12, p } as never, base: 5, arcades: [span] });
const colour = () => '#c0a080';

describe('hladké podloubí v Ultra', () => {
  for (const [name, p] of [['vně jih', ring], ['opačné pořadí bodů', [12, 0, 0, 0, 0, 10, 12, 10]]] as const) it(`plochy míří podle svých normál (${name})`, () => {
    const g = arcadeTrim([{ house: house([...p]), span }], colour), P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index!.array;
    expect(I.length / 3).toBe(arcadeBays(10).centers.length * 5 * (TRIM_SEG + 2) * 2);
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n);
      expect(l).toBeGreaterThan(1e-5);
      expect((n[0] * N[a] + n[1] * N[a + 1] + n[2] * N[a + 2]) / l).toBeGreaterThan(0.9);
    }
    // líc je před zdí ven z domu (z < 0), rub v chodbě
    let min = Infinity, max = -Infinity;
    for (let i = 2; i < P.length; i += 3) { min = Math.min(min, P[i]); max = Math.max(max, P[i]); }
    expect(min).toBeCloseTo(-0.006, 4);
    expect(max).toBeCloseTo(ARCADE_T + 0.006, 4);
    expect([...g.attributes.aFac.array].filter((_, i) => i % 4 === 2).every((z) => z === Math.fround(ARCADE_WALL))).toBe(true);
  });

  it('světlý otvor leží uvnitř lomeného oblouku a zúží se nejvýš o 7 cm', () => {
    const g = arcadeTrim([{ house: house(), span }], colour), P = g.attributes.position.array, { centers, half } = arcadeBays(10), { rise, spring } = archRise(half);
    const mid = ARCADE_T / 2; let seen = 0;
    for (let i = 0; i < P.length; i += 3) {
      const u = (P[i] - 1 - centers[0]) / half, v = (P[i + 1] - 5 - spring) / rise;
      if (Math.abs(P[i + 2] - mid) > mid - 0.01 || Math.abs(u) > 1.01 || v < -1e-6) continue;
      // tětiva pravidelného mnohoúhelníku v příslušném dílku
      const step = Math.PI / ARCH_SEG, t = (Math.floor(Math.min(Math.PI - 1e-9, Math.max(0, Math.atan2(v, u))) / step) + 0.5) * step;
      expect(u * Math.cos(t) + v * Math.sin(t)).toBeLessThanOrEqual(Math.cos(step / 2) + 1e-6);
      expect(half * (1 - Math.hypot(u, v))).toBeLessThan(0.07);
      seen++;
    }
    expect(seen).toBeGreaterThan(TRIM_SEG);
  });

  it('vybírá jen podloubí poblíž kamery', () => {
    expect(nearArcades([house()], 6, -TRIM_DIST + 1)).toHaveLength(1);
    expect(nearArcades([house()], 6, -TRIM_DIST - 1)).toHaveLength(0);
    expect(nearArcades([{ rec: { id: 2, h: 9, p: ring } as never, base: 0 }], 6, 0)).toHaveLength(0);
  });
});
