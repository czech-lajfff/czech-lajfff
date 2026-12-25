import { describe, expect, it } from 'vitest';
import { husSeats, stepOccupancy, wenceslasSeats } from '../../src/city/stepSeats';
import { HUS_KERB } from '../../src/world/landmarkRules';

describe('místa k sezení u pomníků', () => {
  it('Husův pomník: místa na obrubě záhonu po obvodu zahrady, pohledem ven, mimo podstavec', () => {
    const f = { c: [10, -20] as const, a: -0.327 };
    const s = husSeats(f);
    expect(s.length).toBeGreaterThan(60);
    expect(s.length).toBeLessThan(90);
    const c = Math.cos(f.a), sn = Math.sin(f.a);
    for (const p of s) {
      expect(p.top).toBe(HUS_KERB.top);
      // zpět do lokálních souřadnic: vně podstavce (elipsa 12,5 × 7,8), u vstupu ke schodům (z < −10, |x| < 1,5) nikdo
      const dx = p.x - f.c[0], dz = p.z - f.c[1];
      const lx = dx * c + dz * sn, lz = -dx * sn + dz * c;
      expect((lx / 12.5) ** 2 + (lz / 7.8) ** 2).toBeGreaterThan(1);
      expect(lz < -10 && Math.abs(lx) < 1.5).toBe(false);
      // pohled ven: směr pohledu míří od středu zahrady (0; 1,75)
      const ox = dx - (-1.75 * sn), oz = dz - 1.75 * c;
      expect(Math.sin(p.heading) * ox + Math.cos(p.heading) * oz).toBeGreaterThan(0);
    }
    // žádná dvě místa blíž než 0,7 m (ani u lomů obrysu)
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(0.7);
  });

  it('sv. Václav: spodní stupeň plošiny, místa se nepřekrývají', () => {
    const s = wenceslasSeats({ c: [0, 0], a: -2.3027 });
    expect(s.length).toBeGreaterThan(25);
    expect(s.every((p) => p.top === 0.3)).toBe(true);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(0.5);
  });

  it('obsazenost: za tepla odpoledne, ne v noci, v zimě ani v dešti', () => {
    const warm = { temp: 25, rain: 0, snow: 0 };
    expect(stepOccupancy(16.5, warm)).toBeGreaterThan(0.25);
    expect(stepOccupancy(3, warm)).toBe(0);
    expect(stepOccupancy(16.5, { temp: 5, rain: 0, snow: 0 })).toBe(0);
    expect(stepOccupancy(16.5, { temp: 25, rain: 0.5, snow: 0 })).toBe(0);
    expect(stepOccupancy(11, warm)).toBeLessThan(stepOccupancy(16.5, warm));
  });
});
