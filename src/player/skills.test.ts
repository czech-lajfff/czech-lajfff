import { describe, expect, it } from 'vitest';
import { swimFatigueFactor, swimSpeed } from './skills';

describe('kondice plavce', () => {
  it('převádí kondici na tempo v rozmezí rekreačního plavání a zohlední únavu', () => {
    expect(swimSpeed(0, 1)).toBeCloseTo(0.58);
    expect(swimSpeed(245_000, 1)).toBeCloseTo(0.895);
    expect(swimSpeed(0, 0)).toBeLessThan(swimSpeed(0, 1));
    expect(swimSpeed(245_000, 0)).toBeGreaterThan(swimSpeed(0, 0));
  });

  it('kondice zmenšuje úbytek výdrže, ale nikdy ho ve studené vodě nevynuluje', () => {
    expect(swimFatigueFactor(0)).toBe(1);
    expect(swimFatigueFactor(405_000)).toBe(0.5);
  });
});
