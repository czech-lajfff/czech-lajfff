import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { Collision } from '../../src/world/Collision';
import type { Bridges } from '../../src/world/Bridges';
import type { Terrain } from '../../src/world/Terrain';
import { CECH, LEGII, historicDeckProfile } from '../../src/world/historicBridgeLayout';

describe('podélný profil historických mostů', () => {
  it.each([[CECH, 168], [LEGII, 345]] as const)('%s drží výšku nástupů, nad tokem se řídí hladinou', (name, length) => {
    const bank = (s: number) => s < length / 2 ? 5 : 6;
    const low = historicDeckProfile(name, length, 0, bank);
    const high = historicDeckProfile(name, length, 1.15, bank);
    expect(high.height(low.breaks[0] - 3)).toBe(5);
    expect(high.height(low.breaks[3] + 3)).toBe(6);
    expect(high.height(length / 2) - low.height(length / 2)).toBeCloseTo(1.15);
  });
});

describe('lodní kolize pod historickým mostem', () => {
  const opening = { ax: -10, az: 0, bx: 10, bz: 0, base: 6, top: Infinity };
  const make = (base: number, level: number) => new Collision(
    { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, waterLevelNear: () => level } as unknown as Terrain,
    { walls: [], navigationWalls: [{ ...opening, base }] } as unknown as Bridges,
  );
  const crossing = new Polyline([0, -20.7, 0, 20.7]);
  it('nepustí loď, která se mezi hladinu a klenbu nevejde', () => {
    expect(make(6, 1.15).boatRouteClear(crossing, 4.5, 3.3)).toBe(true);
    expect(make(6, 1.15).boatRouteClear(crossing, 5.25, 6.05)).toBe(false);
  });
  it('uzavřené pole funguje v obou směrech a nezasahuje do pěší kolize', () => {
    const collision = make(-Infinity, 1.15);
    expect(collision.boatRouteClear(crossing, 4.5, 3.3)).toBe(false);
    expect(collision.boatRouteClear(new Polyline([0, 20.7, 0, -20.7]), 4.5, 3.3)).toBe(false);
    expect(collision.resolve(0, 0.1, 0.35, 3).hit).toBe(false);
  });
});
