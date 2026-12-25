import { describe, expect, it } from 'vitest';
import { bungeeEventOpen } from '../../src/attractions/bungeeSchedule';

describe('occasional bungee event schedule', () => {
  it('opens on the first weekend of July and August, only during daytime in Sports mode', () => {
    expect(bungeeEventOpen('sports', { y: 2026, m: 7, d: 4 }, 10)).toBe(true);
    expect(bungeeEventOpen('sports', { y: 2026, m: 7, d: 5 }, 16.99)).toBe(true);
    expect(bungeeEventOpen('sports', { y: 2026, m: 8, d: 1 }, 13)).toBe(true);
    expect(bungeeEventOpen('sports', { y: 2026, m: 7, d: 4 }, 9.99)).toBe(false);
    expect(bungeeEventOpen('sports', { y: 2026, m: 7, d: 4 }, 17)).toBe(false);
    expect(bungeeEventOpen('sports', { y: 2026, m: 7, d: 11 }, 13)).toBe(false);
    expect(bungeeEventOpen('sports', { y: 2026, m: 10, d: 3 }, 13)).toBe(false);
  });

  it('does not advertise a fictional event outside Sports mode', () => {
    for (const mode of ['real-life', 'multiplayer', 'mmo', 'god', 'simulation', 'hero', 'tour', 'flood'] as const) {
      expect(bungeeEventOpen(mode, { y: 2026, m: 7, d: 4 }, 13), mode).toBe(false);
    }
  });
});
