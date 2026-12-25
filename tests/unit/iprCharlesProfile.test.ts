import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { CHARLES_STATUES } from '../../src/data/charlesBridge';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { Bridges, chainLines } from '../../src/world/Bridges';
import { pierStations, statueFrames } from '../../src/world/charlesLayout';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { kampaVault } from '../../src/world/iprCharlesProfile';
import { RiverMask } from '../../src/world/river';
import type { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin')), dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  bbox: base.bbox, water, waterLevelAsl: dmr.waterLevelAsl,
  heightAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  bankAt: (x: number, z: number) => sampleHeight(dmr, x, z),
  isWater: (x: number, z: number) => water.isWater(x, z),
  waterLevelAt: (x: number, z: number) => water.levelAt(x, z),
};
const roads = base.bridges.filter(w => w.name === 'Karlův most');
const bridge = new Bridges({ ...base, bridges: roads, bridgeRails: [] }, terrain as Terrain);
const chain = chainLines(bridge.named.map(l => ({ p: l.pts, heights: l.heights })))!;
const axis = new Polyline(chain.p);
const stations = pierStations(statueFrames([{ pts: chain.p, heights: chain.heights, hw: 5 }], CHARLES_STATUES, toLocal), 0);
const at = (s: number) => {
  const [x, z] = axis.sample(s);
  return { x, z, y: bridge.deckAt(x, z)! };
};
const vault = kampaVault(stations, at, 5, terrain)!;

describe('Karlův most – klenba Na Kampě, IPR 1000484', () => {
  it('osadí celé pole mezi třetí a čtvrtou podporou pod nezměněnou deskou', () => {
    expect(stations).toHaveLength(15);
    expect(bridge.kampaStairs.filter(r => r.steps === 25)).toHaveLength(4);
    expect(vault.sections).toHaveLength(18);
    expect(vault.first.s).toBeCloseTo(78.364, 2);
    expect(vault.last.s).toBeCloseTo(100.859, 2);
    // Průsečíky příčných hran SHP s osou od Malé Strany, nikoli výšky vozovky.
    for (const [i, s, h] of [[2, 79.562, 188.629], [5, 83.471, 192.821], [8, 88.744, 194.579],
      [9, 90.488, 194.579], [14, 98.622, 190.220], [15, 99.665, 188.628]]) {
      const q = vault.sections[i];
      expect(q.s).toBeCloseTo(s, 2);
      expect(q.y + dmr.waterLevelAsl).toBeCloseTo(h, 2);
    }
    for (const q of vault.sections) {
      expect(q.y).toBeLessThan(at(q.s).y - 1.4);
      expect(q.ny).toBeLessThan(0);
      expect(Math.hypot(q.ns, q.ny)).toBeCloseTo(1);
    }
  });

  it('chrání nízké boky, ale nechá volnou ulici i chůzi po desce', () => {
    const collision = new Collision(terrain as Terrain, { walls: vault.walls } as Bridges);
    for (const s of [80, 85, 90, 95, 99]) {
      const { x, z, y } = at(s);
      expect(collision.resolve(x, z, 0.35, terrain.heightAt(x, z)).hit).toBe(s === 80 || s === 99);
      expect(collision.resolve(x, z, 0.35, y).hit).toBe(false);
    }
  });

  it('nepřenese řez na jinou osu, pod vodu ani skrz desku', () => {
    expect(kampaVault(stations.slice(1), at, 5, terrain)).toBeNull();
    expect(kampaVault(stations, s => at(s + 1), 5, terrain)).toBeNull();
    expect(kampaVault(stations, s => ({ ...at(s), y: at(s).y - 0.5 }), 5, terrain)).toBeNull();
    expect(kampaVault(stations, at, 5, { ...terrain, isWater: () => true })).toBeNull();
    expect(kampaVault(stations, at, 5, { ...terrain, waterLevelAsl: NaN })).toBeNull();
  });
});
