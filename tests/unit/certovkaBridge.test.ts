import { describe, expect, it } from 'vitest';
import { certovkaBridgeProfile, CERTOVKA_BRIDGE } from '../../src/world/certovkaBridge';

describe('Profil můstku přes Čertovku', () => {
  const BALT = 185.1;
  it('použije kóty ZPS i s jinou kótou herního počátku', () => {
    const zero = certovkaBridgeProfile(0, () => 0);
    const local = certovkaBridgeProfile(BALT, () => 0);
    expect(zero.span.way).toBe(CERTOVKA_BRIDGE);
    expect(zero.span.ha).toBe(188.60);
    expect(zero.span.hb).toBe(188.40);
    expect(zero.underside).toBeCloseTo(188.20);
    expect(local.span.ha + BALT).toBeCloseTo(zero.span.ha);
    expect(local.span.hb + BALT).toBeCloseTo(zero.span.hb);
    expect(local.underside + BALT).toBeCloseTo(zero.underside);
  });

  it('napojí oba břehy a při vzorkování terénu vynechá koryto', () => {
    const sampled: number[][] = [];
    const { west, span, east: [slope, toe] } = certovkaBridgeProfile(BALT, (x, z) => {
      sampled.push([x, z]);
      return x < -980 ? 2.85 : 2.48;
    });
    expect(sampled).toEqual([[west.ax, west.az], [toe.bx, toe.bz]]);
    expect(west.ha).toBeCloseTo(2.88);
    expect(toe.hb).toBeCloseTo(2.51);
    expect(slope.hb + BALT).toBeCloseTo(188.23);
    for (const [a, b] of [[west, span], [span, slope], [slope, toe]]) {
      expect([a.bx, a.bz, a.hb]).toEqual([b.ax, b.az, b.ha]);
    }
  });
});
