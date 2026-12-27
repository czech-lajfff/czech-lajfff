import { describe, expect, it } from 'vitest';
import { SPAWN, startHeading, startPitch } from '../../src/data/startPlace.mjs';

describe('natočení kamery při prvním startu', () => {
  it('na šířku a na tabletu zůstává, na telefonu na výšku se otočí k orloji', () => {
    expect(startHeading(1280, 720)).toBe(SPAWN.heading);
    expect(startHeading(800, 1100)).toBe(SPAWN.heading);
    // Vyšší heading = vlevo, tedy k orloji (π = na sever).
    expect(startHeading(390, 844)).toBeGreaterThan(SPAWN.heading);
    expect(startHeading(390, 844)).toBeLessThan(Math.PI);
    expect(startPitch(1280, 720)).toBe(SPAWN.pitch);
    expect(startPitch(390, 844)).toBeGreaterThan(SPAWN.pitch);
  });
});
