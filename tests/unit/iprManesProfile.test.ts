import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { iprManesProfile, manesSupports } from '../../src/world/iprManesProfile';
import { MANES_FRAME as f } from '../../src/world/manesBridgeLayout';

describe('Mánesův most – řezy DTM Praha 1', () => {
  const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const bank = (s: number) => {
    const { x, z } = f.at(s);
    return sampleHeight(grid, x, z) + 0.15;
  };

  it('sleduje obě osy DI nad řekou a bez schodu se vrací na herní ulice', () => {
    const { height, breaks } = iprManesProfile(f.length, grid.waterLevelAsl, bank)!;
    // Původní uzly DI, nikoli zprůměrované řezy profilu.
    for (const [s, bpv] of [[62.52, 193.92], [64.45, 193.92], [95.49, 194.35], [97.87, 194.35],
      [122.12, 194.41], [125.86, 194.41], [147.63, 194.05], [147.80, 194.05]]) {
      expect(Math.abs(height(s) + grid.waterLevelAsl - bpv)).toBeLessThan(0.05);
    }
    expect(height(-1)).toBe(bank(0));
    expect(height(f.length + 1)).toBe(bank(f.length));
    for (let i = 1; i < breaks.length; i++) {
      const a = breaks[i - 1], b = breaks[i];
      expect(Math.abs(height(b) - height(a)) / (b - a)).toBeLessThan(0.12);
      expect(height(b - 1e-5)).toBeCloseTo(height(b + 1e-5), 5);
    }
  });

  it('bez výškového data nebo při neslučitelných nájezdech nechá profil #497', () => {
    expect(iprManesProfile(f.length, NaN, bank)).toBeNull();
    expect(iprManesProfile(f.length, grid.waterLevelAsl, () => 0)).toBeNull();
  });

  it('srovná podpěry s řezy ZPS a zachová čtyři doložené světlosti', () => {
    const { pierStations, pierHalf, abutments: [west, east] } = manesSupports;
    const sections = [[52.05, 56.91], [97.97, 103.77], [144.81, 149.61]];
    let face = west;
    for (const [i, s] of pierStations.entries()) {
      const [a, b] = sections[i];
      expect(Math.abs(s - (a + b) / 2)).toBeLessThan(0.03);
      expect(s - pierHalf - face).toBeCloseTo(i === 0 ? 38.2 : 41.8, 1);
      face = s + pierHalf;
    }
    expect(east - face).toBeCloseTo(38.2, 1);
    expect(east).toBeCloseTo(187.70);
    expect(west).toBeGreaterThan(13.79);
    expect(west).toBeLessThan(14.45);
  });
});
