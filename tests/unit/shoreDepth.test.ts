import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { deepSpot, DRAFT, HULLS, hullDepth, keepAfloat, START_DEPTH } from '../../src/vehicles/shoreDepth';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = (file: string) => readFileSync(new URL(`../../public/data/${file}`, import.meta.url));
const base = decodeBase(data('world/base.bin')), water = new RiverMask(base.water, readRiver(), base.bbox), terrain = new Terrain(decodeTerrain(data('terrain.bin')), base.bbox, water, 1);
const depth = (x: number, z: number) => (water.isWater(x, z) ? water.levelAt(x, z) - terrain.heightAt(x, z) : -1);
const [x, z] = toLocal(50.0793436, 14.4122267), hull = HULLS.rowboat;

describe('plavidla u břehu', () => {
  it('veslice u Slovanky i prkno u Žlutých lázní začínají celé na hladině a blízko břehu', () => {
    for (const [kind, lat, lon] of [['rowboat', 50.0793436, 14.4122267], ['paddleboard', 50.0515, 14.4145]] as const) {
      const [px, pz] = toLocal(lat, lon), at = deepSpot(depth, { x: px, z: pz, heading: Math.PI }, HULLS[kind])!;
      expect(hullDepth(depth, { ...at, heading: Math.PI }, HULLS[kind]), kind).toBeGreaterThanOrEqual(START_DEPTH);
      expect(Math.hypot(at.x - px, at.z - pz), kind).toBeLessThan(12);
    }
  });

  it('při nájezdu na břeh se trup zastaví na hloubce a zpátky na řeku smí', () => {
    const start = deepSpot(depth, { x, z, heading: Math.PI }, hull)!;
    for (const heading of [Math.PI / 2, 1.1, 2.2]) {
      let at = { ...start, heading: Math.PI };
      for (let i = 0; i < 900; i++) {
        const turn = Math.max(-0.01, Math.min(0.01, heading - at.heading));
        at = keepAfloat(depth, at, { x: at.x + Math.sin(at.heading + turn) * 0.024, z: at.z + Math.cos(at.heading + turn) * 0.024, heading: at.heading + turn }, hull);
        expect(hullDepth(depth, at, hull)).toBeGreaterThanOrEqual(DRAFT - 1e-9);
      }
      const before = at.x;
      for (let i = 0; i < 300; i++) at = keepAfloat(depth, at, { x: at.x - Math.sin(at.heading) * 0.024, z: at.z - Math.cos(at.heading) * 0.024, heading: at.heading }, hull);
      expect(at.x).toBeLessThan(before - 2);
    }
  });

  it('loď uložená na mělčině z ní smí do hloubky', () => {
    const at = { x: x - 5, z, heading: -Math.PI / 2 };
    expect(hullDepth(depth, at, hull)).toBeLessThan(DRAFT);
    expect(keepAfloat(depth, at, { ...at, x: at.x - 0.05 }, hull).x).toBeLessThan(at.x);
    expect(keepAfloat(depth, at, { ...at, x: at.x + 0.05 }, hull).x).toBe(at.x);
  });
});
