import { describe, expect, it } from 'vitest';
import { AutoQuality } from '../../src/core/autoQuality';
import { QUALITY_PRESETS, type GraphicsSettings } from '../../src/settings/Settings';

/** základ, kde jediným účinným stupněm je č. 4 (chodci 1 → 0,5) */
const ped: GraphicsSettings = { ...QUALITY_PRESETS.low, pedDensity: 1, trafficCars: 20, particles: 0.5, drawDistance: 1200, treeDensity: 0.75, pixelRatio: 0.5, shadows: false, houseEconomy: true };
const run = (q: AutoQuality, frames: number[], cpu: number, base: GraphicsSettings, outdoors = true): boolean => {
  let changed = false;
  for (const ms of frames) changed = q.add(ms, cpu, base, 2, outdoors) || changed;
  return changed;
};
const even = (count: number, ms: number): number[] => Array<number>(count).fill(ms);

describe('Auto: meze měření', () => {
  it('pomalý interiér ani metro neubere venkovní stupeň, pomalá ulice ano', () => {
    const q = new AutoQuality();
    for (let i = 0; i < 40; i++) run(q, even(20, 50), 40, QUALITY_PRESETS.ultra, false);
    expect(q.taken).toEqual([]);
    expect(q.stuck).toBe(false);
    expect(q.strained).toBe(false);
    for (let i = 0; i < 10; i++) run(q, even(20, 50), 40, QUALITY_PRESETS.ultra);
    expect(q.level).toBeGreaterThan(0);
  });

  it('pravidelný zásek delší než vteřina nevrátí detail a pomalá okna kolem něj nemaže', () => {
    const q = new AutoQuality();
    q.restore([4]);
    for (let i = 0; i < 300; i++) run(q, [...even(64, 16), 1500], 8, ped); // skutečných asi 26 FPS
    expect(q.taken).toEqual([4]);
    expect(q.spare).toBe(false);
    const slow = new AutoQuality();
    for (let i = 0; i < 10; i++) run(slow, [...even(20, 50), 1500], 40, QUALITY_PRESETS.ultra);
    expect(slow.level).toBeGreaterThan(0);
  });
  it('jeden dlouhý zásek rychlému stroji vrácení jen odloží', () => {
    const q = new AutoQuality();
    q.restore([4]);
    for (let i = 0; i < 8; i++) run(q, even(63, 16), 8, ped);
    run(q, [1500], 8, ped);
    for (let i = 0; i < 20; i++) run(q, even(63, 16), 8, ped);
    expect(q.taken).toEqual([]);
  });

  /** stroj na hraně: se škrtnutým stupněm `light` ms na snímek, bez něj `full`; vrací počet změn za `hours` hodin */
  const play = (q: AutoQuality, hours: number, light: number, full = 40): number => {
    let changes = 0;
    for (let t = 0; t < hours * 3600;) {
      const ms = q.level ? light : full, count = Math.max(8, Math.ceil(1000 / ms));
      if (run(q, even(count, ms), 30, ped)) changes++;
      t += count * ms / 1000;
    }
    return changes;
  };
  it('stupeň, který se opakovaně neudrží, se nakonec přestane zkoušet a slabý stroj v něm nezůstane', () => {
    const q = new AutoQuality();
    q.restore([4]);
    expect(play(q, 8, 20)).toBeLessThanOrEqual(12);
    expect(q.taken).toEqual([4]);
    expect(play(q, 8, 20)).toBe(0);
  });
  it('po znatelném zrychlení se zablokovaný stupeň vrátí a rychlý stroj nezůstane nízko', () => {
    const q = new AutoQuality();
    q.restore([4]);
    play(q, 8, 20);
    expect(play(q, 1, 12, 16)).toBe(1);
    expect(q.taken).toEqual([]);
  });
});
