// Zjednodušení obrysů v pipeline (#100): body se odebírají jen do odchylky 0,15 m od výsledného obrysu a do změny
// plochy 1 %, roh se shlukem drobných bodů zůstane (dřív zmizel: U Kamenného zvonu 688 → 441 m², relation 86353
// 1 163 → 2 m²).
import { describe, it, expect } from 'vitest';
// @ts-expect-error — sdílený JS modul pipeline
import { simplifyRing, ringArea } from '../../tools/lib/outline.mjs';

/** obrys domu U Kamenného zvonu (relation 10437481) v lokálních souřadnicích po zaokrouhlení na 0,1 m */
const STONE_BELL = [43.3, -40.4, 45.6, -41.1, 46.5, -40.5, 48.1, -39.5, 48.5, -38.4, 56.3, -41.5, 52.7, -50.8, 72.1, -57.6, 72.2, -57.3, 73.9, -58, 80.2, -39.7, 77.9, -38.8, 55.7, -30.1, 52.2, -28.6, 41.5, -24.1, 41.5, -24, 41.5, -23.9, 41.5, -23.8, 41.4, -23.7, 41.3, -23.7, 41.3, -23.7, 41.2, -23.7, 41.1, -23.7, 41, -23.8, 41, -23.8, 40.9, -23.9, 40.9, -24, 41, -24.1, 41, -24.2, 41.1, -24.2, 38.7, -29.1, 36.2, -34.2, 36, -34.8, 41.5, -37.8, 43.1, -38.7];
/** relation 86353 (zubaté hrany s body po 0,1–0,5 m) */
const R86353 = [-329.5, 769.6, -327.5, 776.3, -327.7, 776.3, -325.5, 784, -325.4, 783.9, -325.3, 784.2, -324.9, 784.1, -323.6, 788.6, -324.1, 788.7, -324, 788.9, -324.2, 789, -322, 796.6, -321.9, 796.6, -321.8, 797, -321.7, 796.9, -320, 803.5, -348.5, 815.9, -348.6, 816, -351.9, 806.4, -357.4, 789.3, -360.4, 780.2, -360.3, 780.2];

/** největší vzdálenost bodů ringu `p` od obrysu `q` */
function hausdorff(p: number[], q: number[]): number {
  let worst = 0;
  for (let i = 0; i < p.length; i += 2) {
    let best = Infinity;
    for (let j = 0; j < q.length; j += 2) {
      const ax = q[j], az = q[j + 1], bx = q[(j + 2) % q.length], bz = q[(j + 3) % q.length];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      const t = L2 ? Math.max(0, Math.min(1, ((p[i] - ax) * dx + (p[i + 1] - az) * dz) / L2)) : 0;
      best = Math.min(best, Math.hypot(p[i] - ax - t * dx, p[i + 1] - az - t * dz));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

describe('simplifyRing', () => {
  it('odstraní duplicitní a kolineární body obdélníku', () => {
    const r = [0, 0, 5, 0, 10, 0, 10, 0, 10, 4, 10, 8, 0, 8, 0, 8.04];
    const s = simplifyRing(r);
    expect(s.slice(0, 6)).toEqual([0, 0, 10, 0, 10, 8]);
    expect(s).toHaveLength(8); // z bodů 0, 8 a 0, 8,04 zůstane jeden
    expect(Math.abs(ringArea(s) - 80)).toBeLessThan(0.3);
  });
  it('zachová plochu a tvar obrysů se shluky drobných bodů (U Kamenného zvonu, relation 86353)', () => {
    for (const ring of [STONE_BELL, R86353]) {
      const s = simplifyRing(ring);
      expect(s.length).toBeLessThan(ring.length);
      expect(Math.abs(ringArea(s) - ringArea(ring)) / Math.abs(ringArea(ring))).toBeLessThan(0.01);
      expect(hausdorff(ring, s)).toBeLessThanOrEqual(0.15 + 1e-9);
      expect(Math.sign(ringArea(s))).toBe(Math.sign(ringArea(ring)));
    }
    expect(Math.abs(ringArea(simplifyRing(STONE_BELL)))).toBeGreaterThan(680);
  });
  it('roh se shlukem bodů po 0,2 m neukousne (dřív zmizel celý roh L)', () => {
    const L = [0, 0, 35.8, 0, 36, 0, 36, 0.2, 36, 11, 18, 11, 18, 22, 0.2, 22, 0, 22, 0, 21.8];
    const s = simplifyRing(L);
    expect(Math.abs(ringArea(s))).toBeCloseTo(Math.abs(ringArea(L)), 0);
    expect(hausdorff(L, s)).toBeLessThanOrEqual(0.15 + 1e-9);
  });
  it('malý kruh (věžička) nezmenší o víc než 1 % a nechá aspoň trojúhelník', () => {
    const c = Array.from({ length: 20 }, (_, i) => [Math.round(Math.cos((i / 20) * Math.PI * 2) * 9) / 10, Math.round(Math.sin((i / 20) * Math.PI * 2) * 9) / 10]).flat();
    const s = simplifyRing(c);
    expect(s.length).toBeGreaterThanOrEqual(6);
    expect(Math.abs(ringArea(s) - ringArea(c)) / Math.abs(ringArea(c))).toBeLessThanOrEqual(0.01 + 1e-9);
    expect(simplifyRing([0, 0, 1, 0, 0, 1])).toEqual([0, 0, 1, 0, 0, 1]);
  });
  it('je deterministické a nemění vstup', () => {
    const copy = R86353.slice();
    expect(simplifyRing(R86353)).toEqual(simplifyRing(copy));
    expect(copy).toEqual(R86353);
  });
});
