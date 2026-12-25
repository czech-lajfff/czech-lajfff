import { describe, expect, it } from 'vitest';
import { MAT } from '../../src/vehicles/ultra/parts';
import { METRO_DOORS, METRO_GRIPS, METRO_POLES, metroParts, metroSpots } from '../../src/vehicles/ultra/metroCar';

describe('vůz metra Ultra', () => {
  it('geometrie je platná, uvnitř vozu a v rozpočtu scény', () => {
    for (const line of ['A', 'C']) {
      const p = metroParts(line), g = p.solid.build(), a = g.getAttribute('position').array;
      expect(a.every(Number.isFinite)).toBe(true);
      expect(p.solid.idx.reduce((m, i) => Math.max(m, i), 0)).toBeLessThan(p.solid.mat.length);
      expect(g.boundingBox!.max.x).toBeLessThan(1.45); expect(g.boundingBox!.max.y).toBeLessThan(2.45); expect(g.boundingBox!.max.z).toBeLessThanOrEqual(9.01);
      expect((p.solid.idx.length + p.glass.idx.length) / 3).toBeLessThan(120_000);
    }
  });
  it('strop a boky míří dovnitř vozu', () => {
    const p = metroParts('A').solid;
    let wrong = 0, seen = 0;
    for (let i = 0; i < p.idx.length; i += 3) {
      const [a, b, c] = [p.idx[i], p.idx[i + 1], p.idx[i + 2]], v = (k: number, o: number) => p.pos[k * 3 + o];
      const ny = (v(b, 2) - v(a, 2)) * (v(c, 0) - v(a, 0)) - (v(b, 0) - v(a, 0)) * (v(c, 2) - v(a, 2));
      // trojúhelníky přes celou délku stropu
      if (Math.abs(v(a, 2) - v(b, 2)) + Math.abs(v(a, 2) - v(c, 2)) < 17 || Math.min(v(a, 1), v(b, 1), v(c, 1)) < 2.2) continue;
      seen++; if (ny > 0) wrong++;
    }
    expect(seen).toBeGreaterThan(8); expect(wrong).toBe(0);
  });
  it('zástěny u lavic jsou z čirého skla, okna a dveře z kouřového', () => {
    const { glass } = metroParts('A');
    let clear = 0, smoked = 0;
    for (let i = 0; i < glass.mat.length; i++) {
      const inner = Math.abs(glass.pos[i * 3]) < 1.3;
      expect(glass.mat[i], `x ${glass.pos[i * 3]}`).toBe(inner ? MAT.COVER : MAT.GLASS);
      if (inner) clear++; else smoked++;
    }
    expect(clear).toBeGreaterThan(0); expect(smoked).toBeGreaterThan(0);
  });
  it('držadla nevisí stojícím do hlavy a ve voze jich zůstává dost', () => {
    for (const s of metroSpots().stands) for (const g of METRO_GRIPS) expect(Math.hypot(s.x - g.x, s.z - g.z), `${s.x} ${s.z} u držadla ${g.x} ${g.z}`).toBeGreaterThan(0.33);
    expect(METRO_GRIPS.length).toBeGreaterThan(55);
  });
  it('nikdo nesedí ve dveřích, nestojí na sedadle ani u kamery a lidé se nepřekrývají', () => {
    const { seats, stands } = metroSpots(), all = [...seats, ...stands];
    expect(seats.length).toBeGreaterThan(20); expect(METRO_POLES).toHaveLength(18);
    for (const s of seats) for (const d of METRO_DOORS) expect(Math.abs(s.z - d)).toBeGreaterThan(0.65);
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.x} ${a.z} × ${b.x} ${b.z}`).toBeGreaterThan(0.45);
      if (a.seat === undefined) expect(Math.hypot(a.x + 0.2, a.z - 0.4)).toBeGreaterThan(1.5);
      // tyč neprochází stojící postavou
      if (a.seat === undefined) for (const p of METRO_POLES) expect(Math.hypot(a.x - p.x, a.z - p.z), `${a.x} ${a.z} u tyče ${p.x} ${p.z}`).toBeGreaterThanOrEqual(0.35);
    }
  });
});
