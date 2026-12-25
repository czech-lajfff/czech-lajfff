import { describe, expect, it } from 'vitest';
import { cruiseUnderway, paddleAngle } from '../../src/transit/cruiseCalendar';

const cruise = (m: number, d: number, h: number, kind: Parameters<typeof cruiseUnderway>[0] = 'vltava') =>
  cruiseUnderway(kind, new Date(2026, m - 1, d, 12), h * 3600);

describe('Výletní lodě', () => {
  it('nasazuje Vltavu jen o víkendu v sezóně a ne po zářijovém odstavení', () => {
    expect(cruise(6, 13, 12)).toBe(true);
    expect(cruise(9, 12, 12)).toBe(true);
    expect(cruise(6, 15, 12)).toBe(false);
    expect(cruise(9, 19, 12)).toBe(false);
    expect(cruise(12, 26, 12)).toBe(false);
    expect(cruise(6, 13, 8.49)).toBe(false);
    expect(cruise(6, 13, 8.5)).toBe(true);
    expect(cruise(6, 13, 18)).toBe(false);
  });

  it('Vyšehrad nevypravuje, moderní plavidlo pluje o denní provozní době i v zimě', () => {
    expect(cruise(7, 18, 12, 'vysehrad')).toBe(false);
    expect(cruise(12, 31, 12, 'modern')).toBe(true);
    expect(cruise(12, 31, 21, 'modern')).toBe(false);
  });

  it('otáčí kolesem podle ujeté dráhy, s poměrem k poloměru', () => {
    expect(paddleAngle(0, 1.5)).toBe(0);
    expect(paddleAngle(1.5, 1.5)).toBe(1);
    expect(paddleAngle(3, 1.5)).toBe(2);
    expect(paddleAngle(1.5 * (2 * Math.PI + .4), 1.5)).toBeCloseTo(.4);
  });
});
