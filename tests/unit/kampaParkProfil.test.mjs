import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { deckFrame } from '../../src/world/bridgeEdges';
import { RAMP_SLOPE } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { bankSection, depthLimits, parkProfile } from '../../tools/ipr-3d/kampa-park-profil.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const data = file => readFileSync('public/data/' + file);
const base = decodeBase(data('world/base.bin'));
const dmr = decodeTerrain(data('terrain.bin'));
const water = new RiverMask(base.water, readRiver(), base.bbox);
const terrain = {
  heightAt: (x, z) => sampleHeight(dmr, x, z),
  isWater: (x, z) => water.isWater(x, z),
  waterLevelAt: (x, z) => water.levelAt(x, z),
};
const { id, p, w } = base.bridges.find(r => r.id === 28702063);
const [ax, az, bx, bz] = p;
const span = { ax, az, bx, bz, hw: w / 2 + 0.3 };
const { length, station, offset } = deckFrame(...p);
const plan = () => parkProfile(id, span, terrain, RAMP_SLOPE);

describe('Kampa – souvislý pokus na cestě do Nosticovy zahrady', () => {
  it('odlišuje odbočku se schody od přímého pokračování lávky', () => {
    const { roads } = decodeTile(data('world/t_-2_0.bin'));
    const way = id => roads.find(r => r.id === id);
    const west = way(28702057), steps = way(297318155), east = way(1234073371);
    expect([west.t, way(id).t, east.t, steps.t]).toEqual(['footway', 'footway', 'footway', 'steps']);
    expect([...west.p.slice(-2), ...east.p.slice(0, 2)]).toEqual([...p]);
    expect(steps.p.slice(-2)).toEqual(west.p.slice(-4, -2));
    expect(station(...steps.p.slice(-2))).toBeLessThan(-7);
    expect(station(...east.p.slice(-2))).toBeGreaterThan(length + 6.6);
    expect(terrain.isWater(ax, az)).toBe(true);
    expect(terrain.isWater(bx, bz)).toBe(false);
  });

  it('bez nástupů nestačí ani nulová tloušťka; vyčíslí dosah obou břehů po 1 cm', () => {
    const banks = [-1, 1].map(side => Array.from({ length: 601 }, (_, i) =>
      bankSection(span, terrain, side < 0 ? -i / 100 : length + i / 100)));
    const [west, east] = banks.map(rows => rows[0]);
    expect([west.wet, east.wet]).toEqual([8, 0]);
    // I kdyby šlo využít nejnižší terén + celý povolený schod.
    const reach = RAMP_SLOPE * (length / 2 - 1.5);
    expect(west.low + 0.12 + reach).toBeLessThan(3.03);
    expect(east.low + 0.12 + reach).toBeGreaterThan(3.03 + 0.60);
    const distances = (slope, left, right, required) => banks.map((rows, side) =>
      rows.findIndex(({ lip }, i) => lip !== null &&
        lip + slope * (length / 2 - (side ? right : left) + i / 100) >= required + 0.60));
    expect(distances(RAMP_SLOPE, 1.5, 1.5, 3.03)).toEqual([130, 0]);
    expect(distances(0.10, 5.3, 3.9, 3.40)).toEqual([575, 236]);
  });

  it('zachová obě čela #704, oporu na zlomech a sklon i přesahy v mezích', () => {
    const { parts, knots, guards } = plan();
    expect(parts).toHaveLength(3);
    expect(knots[0][0]).toBe(-5.8);
    expect(knots[0][1]).toBeCloseTo(3.0313, 4);
    expect(knots[3][0]).toBeCloseTo(length + 2.6, 9);
    expect(knots[3][1]).toBeCloseTo(3.2415, 4);
    for (const [i, { slab, floor, depth }] of parts.entries()) {
      expect(depth).toBe(0.6);
      expect(floor.clipStartCap && floor.clipEndCap).toBe(true);
      for (const s of [slab, floor]) {
        const a = station(s.ax, s.az), b = station(s.bx, s.bz);
        expect(a).toBeCloseTo(knots[i][0], 9);
        expect(s.ha).toBe(knots[i][1]);
        expect(b).toBeCloseTo(knots[i + 1][0], s === slab || i === 2 ? 9 : 5);
        const slope = (s.hb - s.ha) / (b - a);
        expect(Math.abs(slope)).toBeLessThanOrEqual(RAMP_SLOPE);
        expect(s.ha + slope * (knots[i + 1][0] - a)).toBeCloseTo(knots[i + 1][1], 9);
      }
    }
    expect(guards).toHaveLength(6);
    for (const { wall } of guards) {
      expect(Math.abs(offset(wall.ax, wall.az))).toBeCloseTo(1.05, 9);
      expect(station(wall.bx, wall.bz)).toBeLessThanOrEqual(length + 1e-9);
    }
  });

  it('rozliší aktivní břeh podle rozsahu vody a nezamění mez se skutečnou tloušťkou', () => {
    const { limit, knots } = plan();
    expect(limit.max).toBe(limit.west);
    expect(limit.max).toBeGreaterThan(0.607);
    expect(limit.max).toBeLessThan(0.608);
    expect(limit.east).toBeCloseTo(0.638, 3);
    const input = { length, first: knots[0][1], last: knots[3][1], left: 1.5, right: 1.5, required: 3.03 };
    const full = depthLimits({ ...input, slope: RAMP_SLOPE });
    expect(full.max).toBe(full.east);
    expect(full.max).toBeCloseTo(1.455, 3);
    expect(depthLimits({ ...input, slope: 0.1 }).max).toBeCloseTo(1.248, 3);
    expect(depthLimits({ ...input, slope: 0.1, ceiling: 4.2 }).max).toBeCloseTo(1.17, 8);
    expect(depthLimits({ ...input, slope: 0.001 })).toBeNull();
    expect(depthLimits({ ...input, slope: 0.1, right: 10 })).toBeNull();
  });

  it('nesáhne na jiné úseky a odmítne nepřípustný sklon, mokrý či šikmý šev i vyšší hladinu', () => {
    expect(parkProfile(id + 1, span, terrain, RAMP_SLOPE)).toBeNull();
    for (const change of [{ rail: true }, { hw: 1.6 }, { az: az + 0.01 }]) {
      expect(parkProfile(id, { ...span, ...change }, terrain, RAMP_SLOPE)).toBeNull();
    }
    expect(parkProfile(id, span, terrain, 0.099)).toBeNull();
    for (const change of [{ isWater: () => true }, { isWater: () => false }, { waterLevelAt: () => 1.16 },
      { heightAt: (x, z) => 3 + offset(x, z) * 0.1 }, { heightAt: () => NaN }]) {
      expect(parkProfile(id, span, { ...terrain, ...change }, RAMP_SLOPE)).toBeNull();
    }
  });
});
