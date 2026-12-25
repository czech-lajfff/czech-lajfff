import { describe, expect, it } from 'vitest';
import { accidentCase, accidentLayout, accidentStars, ACCIDENTS, toWorld } from './accidentLogic';

describe('zajištění místa nehody', () => {
  it('všechny případy se vystřídají a stejné semínko dá stejný', () => {
    expect(new Set([0, 1, 2].map(s => accidentCase(s).id)).size).toBe(ACCIDENTS.length);
    expect(accidentCase(7)).toBe(accidentCase(7));
  });
  it('kužely kryjí vozy, nestojí v protisměru a hlídka fotí mimo něj', () => {
    for (const width of [5.5, 7, 9]) {
      const l = accidentLayout(width / 4, width / 2);
      for (const p of [...l.cones, ...l.photos]) expect(p.x).toBeLessThan(0.8);
      // Zadní hrana kuželů je dost daleko za zadním vozem.
      expect(Math.min(...l.cones.map(c => c.z))).toBeLessThan(l.cars[1].z - 15);
      for (const d of l.drivers) expect(d.x).toBeLessThan(-width / 2);
      const back = l.zone.z - l.zone.length / 2, front = l.zone.z + l.zone.length / 2;
      for (const c of l.cones) { expect(c.z).toBeGreaterThan(back); expect(c.z).toBeLessThan(front); }
    }
  });
  it('převod do světa: vpravo od směru na sever je východ', () => {
    // sever = −z, tedy směr π; pravý bok má záporné x
    const p = toWorld({ x: -2, z: 0 }, { x: 10, z: 10, heading: Math.PI });
    expect(p.x).toBeCloseTo(12); expect(p.z).toBeCloseTo(10);
  });
  it('hodnocení ubírá za chyby i nekryté místo', () => {
    expect(accidentStars(0, true)).toBe(5);
    expect(accidentStars(2, false)).toBe(2);
    expect(accidentStars(9, false)).toBe(1);
  });
});
