import { describe, expect, it } from 'vitest';
import { PARTER_H } from '../../src/world/facade';
import {
  cornerInset, CORNICE_D, CORNICE_H, hasCorniceReturn, LIP, soffitInset, UPPER_START,
} from '../../src/world/iprFacadeLevels';

describe('iprFacadeLevels', () => {
  it('soffitInset odečte od výšky okapu 0,16 m a podhledový přesah římsy', () => {
    expect(CORNICE_D).toBe(0.4);
    expect(CORNICE_H).toBe(0.42);
    expect(LIP).toBe(0.02);
    // 10 − 0,16 − (0,4 − 0,02) × (0,42 + 0,4 − 0,16) / 0,4 = 10 − 0,787
    expect(soffitInset(10)).toBeCloseTo(9.213, 12);
    expect(soffitInset(0)).toBeCloseTo(-0.787, 12);
    expect(UPPER_START).toBeCloseTo(PARTER_H + 0.01, 12);
  });

  it('soffitInset se posouvá přesně s výškou okapu', () => {
    expect(soffitInset(15) - soffitInset(10)).toBeCloseTo(5, 12);
    expect(soffitInset(10) - soffitInset(3.5)).toBeCloseTo(6.5, 12);
    expect(soffitInset(10)).toBeLessThan(10);
  });

  it('hasCorniceReturn pozná jen vnitřní roh z evidence (30790254)', () => {
    expect(hasCorniceReturn(30790254)).toBe(true);
    expect(hasCorniceReturn(30790253)).toBe(false);
    expect(hasCorniceReturn(30790255)).toBe(false);
    expect(hasCorniceReturn(30325707)).toBe(false);
    expect(hasCorniceReturn(34686709)).toBe(false);
    expect(hasCorniceReturn(0)).toBe(false);
    expect(hasCorniceReturn(-1)).toBe(false);
  });

  it('cornerInset pro pravý úhel a záporný oblouk vrací vyložení římsy 0,4 m', () => {
    // a směr +x délky 10, b směr +z délky 8: dot = 0, inset = 1 × 0,4 / (1 + 0).
    expect(cornerInset([1, 0, 10], [0, 1, 8], -1)).toBeCloseTo(0.4, 12);
    expect(cornerInset([1, 0, 10], [0, 1, 8], -0.5)).toBeCloseTo(0.2, 12);
  });

  it('cornerInset se zmenšuje s rostoucím tečným součinem směrů', () => {
    const b = [0.5, Math.sqrt(0.75), 8];
    // dot = 0,5: inset = 0,4 / 1,5
    expect(cornerInset([1, 0, 10], b, -1)).toBeCloseTo(0.4 / 1.5, 12);
    expect(cornerInset([1, 0, 10], b, -1)).toBeLessThan(0.4);
  });

  it('cornerInset odmítne kladný a nulový oblouk, tupý úhel i inset přesahující kratší stranu', () => {
    expect(cornerInset([1, 0, 10], [0, 1, 8], 0)).toBeUndefined();
    expect(cornerInset([1, 0, 10], [0, 1, 8], 1)).toBeUndefined();
    // Tupý úhel (dot −0,5) zakázaný i se záporným obloukem.
    expect(cornerInset([1, 0, 10], [-0.5, Math.sqrt(0.75), 8], -1)).toBeUndefined();
    // Kratší strana 0,3 m je pod insetem 0,4 m; přesně 0,4 m také nestačí (striktní <).
    expect(cornerInset([1, 0, 0.3], [0, 1, 8], -1)).toBeUndefined();
    expect(cornerInset([1, 0, 0.4], [0, 1, 8], -1)).toBeUndefined();
    expect(cornerInset([1, 0, 0.41], [0, 1, 8], -1)).toBeCloseTo(0.4, 12);
  });
});
