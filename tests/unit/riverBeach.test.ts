import { describe, expect, it } from 'vitest';
import {
  BOOTH, CABINS, COURTS, DESK, KIDS, KIOSKS, LOUNGERS, PIER, PLAY, POOLS, SHOWERS, STAIRS, TABLES, TABLE_TENNIS, beachPoint, beachUv,
  inRiverBeach, loungerOccupancy, pierHeight, pierSteps, riverBeachHours, stairHeight, stairSteps,
} from '../../src/attractions/riverBeachLogic';
import { pointInRing } from '../../src/core/util';
import type { AreaRec } from '../../src/data/types';
import { addLawns, addLawnTrees } from '../../src/world/lawns';

const day = (m: number, d = 15) => ({ y: 2026, m, d });
const fine = { temp: 27, rain: 0, snow: 0 };

describe('Žluté lázně', () => {
  it('mají otevřeno od května do září 9–22 h', () => {
    expect(riverBeachHours(day(4, 30))).toBeNull();
    expect(riverBeachHours(day(5, 1))).toEqual({ open: 9, close: 22 });
    expect(riverBeachHours(day(9, 30))).toEqual({ open: 9, close: 22 });
    expect(riverBeachHours(day(10, 1))).toBeNull();
  });

  it('kurty leží v písčitém obdélníku z OSM a lehátka mimo něj', () => {
    const uv = (p: { x: number; z: number }) => {
      const o = beachPoint(0, 0), dx = p.x - o.x, dz = p.z - o.z;
      return [dx * -0.335 + dz * 0.942, dx * 0.942 + dz * 0.335];
    };
    for (const c of COURTS) {
      const [u, v] = uv(c);
      expect(u).toBeGreaterThan(4.5); expect(u).toBeLessThan(57.4);
      expect(v).toBeGreaterThan(8); expect(v).toBeLessThan(15.6);
    }
    for (const l of LOUNGERS) {
      const [u, v] = uv(l);
      expect(v < -3 || u > 66).toBe(true);
      expect(inRiverBeach(l.x, l.z)).toBe(true);
    }
    expect(Math.hypot(DESK.x - BOOTH.x, DESK.z - BOOTH.z)).toBeCloseTo(2);
  });

  it('lehátka se plní jen za tepla, sucha a v provozní době', () => {
    expect(loungerOccupancy(day(7), 15, fine)).toBeGreaterThan(0.7);
    expect(loungerOccupancy(day(7), 15, { ...fine, rain: 0.2 })).toBe(0);
    expect(loungerOccupancy(day(7), 15, { ...fine, temp: 15 })).toBe(0);
    expect(loungerOccupancy(day(7), 23, fine)).toBe(0);
    expect(loungerOccupancy(day(12), 15, fine)).toBe(0);
  });

  it('schodiště sejde z břehu pod hladinu, nikde není pod terénem a jde vyjít', () => {
    const level = -0.5, ground = (s: number) => s < 5 ? 3 - s * 0.35 : level - 2.5;
    const steps = stairSteps(3.05, level, ground);
    expect(steps.at(-1)!.y).toBeLessThanOrEqual(level - STAIRS.below);
    steps.forEach((p, i) => {
      expect(p.y).toBeGreaterThan(ground(p.s));
      if (i) expect(steps[i - 1].y - p.y).toBeLessThan(0.6);
    });
    expect(stairHeight(steps, STAIRS.x + STAIRS.dx * 0.1, STAIRS.z + STAIRS.dz * 0.1)).toBe(3.05);
    expect(stairHeight(steps, STAIRS.x - STAIRS.dx, STAIRS.z - STAIRS.dz)).toBeUndefined();
    expect(stairHeight(steps, STAIRS.x + STAIRS.dz * 3, STAIRS.z - STAIRS.dx * 3)).toBeUndefined();
  });

  it('louku dostanou jen dlaždice, do kterých zasahuje, a jen jednou', () => {
    const at = (x: number, z: number) => { const areas: AreaRec[] = []; addLawns(areas, x, z, 500); addLawns(areas, x, z, 500); return areas; };
    expect(at(-1000, 4000).map(a => a.k)).toEqual(['grass']);
    expect(at(0, 0)).toEqual([]);
    const [lawn] = at(-1000, 4000);
    for (const p of [...LOUNGERS, ...COURTS, ...KIOSKS, ...TABLES, PLAY.tower, PLAY.swing]) expect(pointInRing(p.x, p.z, lawn.p)).toBe(true);
  });

  it('vybavení leží v placeném areálu a kusy se nepřekrývají', () => {
    const pieces = [
      ...KIOSKS.map(p => ({ ...p, r: 2.6 })), ...TABLES.map(p => ({ ...p, r: 1 })), ...TABLE_TENNIS.map(p => ({ ...p, r: 1.4 })), { ...CABINS, r: 3.1 },
      ...SHOWERS.map(p => ({ ...p, r: 0.5 })), ...LOUNGERS.map(p => ({ ...p, r: 0.6 })), ...POOLS.map(p => ({ ...beachPoint(p.u, p.v), r: p.hu })),
      { ...PLAY.tower, r: 1.2 }, { ...PLAY.swing, r: 2 }, { ...PLAY.sandpit, r: 1.8 },
    ];
    pieces.forEach((p, i) => {
      expect(inRiverBeach(p.x, p.z)).toBe(true);
      for (const q of pieces.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.z - q.z), `${beachUv(p.x, p.z)} a ${beachUv(q.x, q.z)}`).toBeGreaterThan(p.r + q.r);
    });
    for (const p of [...POOLS.map(p => beachPoint(p.u, p.v)), PLAY.tower, PLAY.swing, PLAY.sandpit]) {
      const [u, v] = beachUv(p.x, p.z);
      expect(u > KIDS.u0 && u < KIDS.u1 && v > KIDS.v0 && v < KIDS.v1).toBe(true);
    }
  });

  it('po mole se dá sejít z břehu až na plovoucí hlavu', () => {
    const ground = (v: number) => Math.max(-3, 2.9 + (v + 4) * 0.22), steps = pierSteps(-0.5, ground);
    steps.forEach((p, i) => { if (i) expect(Math.abs(steps[i - 1].y - p.y)).toBeLessThan(0.45); });
    const at = (u: number, v: number) => { const p = beachPoint(u, v); return pierHeight(steps, p.x, p.z); };
    expect(at(PIER.u, PIER.head.v)).toBeCloseTo(-0.5 + PIER.freeboard);
    expect(at(PIER.u + 2, PIER.head.v)).toBeCloseTo(-0.5 + PIER.freeboard);
    expect(at(PIER.u, PIER.v - 0.01)).toBeCloseTo(ground(PIER.v) + 0.06, 1);
    for (const p of [...LOUNGERS, ...TABLES, ...KIOSKS, ...SHOWERS]) { const [u, v] = beachUv(p.x, p.z); expect(Math.abs(u - PIER.u) > 2 || v > PIER.v + 1.5).toBe(true); }
    expect(at(PIER.u + 2, -10)).toBeUndefined();
    expect(at(PIER.u, PIER.v + 1)).toBeUndefined();
  });

  it('stromy dostane každá dlaždice jen svoje a žádný nestojí na vybavení', () => {
    const at = (x: number, z: number) => { const t = { trees: new Float32Array(), treeInfo: new Float32Array() }; addLawnTrees(t, x, z, 500); return t; };
    const { trees, treeInfo } = at(-1000, 4000);
    expect(trees.length).toBe(treeInfo.length);
    expect(trees.length / 2).toBeGreaterThan(15);
    expect(at(0, 0).trees).toHaveLength(0);
    for (let i = 0; i < trees.length; i += 2) for (const p of [...KIOSKS, ...TABLES, ...TABLE_TENNIS, ...LOUNGERS, ...COURTS, CABINS, PLAY.tower, PLAY.swing]) {
      expect(Math.hypot(trees[i] - p.x, trees[i + 1] - p.z)).toBeGreaterThan(2);
    }
  });
});
