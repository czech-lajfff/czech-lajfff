import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import { arcadeCrossesBuilding } from '../../src/world/arcades';
import { markArcades, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { Collision } from '../../src/world/Collision';
import { isArcade, isBuildingPassage } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';

const terrain = { bbox: { minX: -8000, minZ: -8000, maxX: 8000, maxZ: 8000 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const house = { rec: { id: 1, h: 12, p: Float32Array.of(0, 0, 20, 0, 20, 12, 0, 12) }, base: 0, top: 12 };

function city(passages: Pick<RoadRec, 'p' | 'w' | 'arc' | 'id'>[]) {
  return new Collision(terrain as never, { walls: [], deckAt: () => null } as never, passages.map((r) => r.p), passages.map((r) => r.w), passages.map((r) => isArcade(r)));
}

function blocked(c: Collision, p: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], l = Math.hypot(dx, dz) || 1;
    for (let s = 0; s <= l; s += 0.25) if (c.resolve(p[i] + dx * s / l, p[i + 1] + dz * s / l, 0.35, 0).hit) n++;
  }
  return n;
}

describe('podloubí, které dům kříží napříč', () => {
  it('findArcades příčný průchod neotevře, kolize a plán ano', () => {
    const way = { id: 9, p: Float32Array.of(10, -4, 10, 16), w: 2.5, t: 'footway', bp: 1 as const, arc: 1 as const };
    expect(arcadeCrossesBuilding(house.rec, way)).toBe(true);
    const along = { id: 8, p: Float32Array.of(-4, 1.8, 24, 1.8), w: 2.5, t: 'footway', bp: 1 as const, arc: 1 as const };
    const arcade = [{ ...house, rec: { ...house.rec, p: house.rec.p.slice() } }] as unknown as PlacedBuilding[];
    markArcades(arcade, [along as RoadRec]);
    expect(arcadeCrossesBuilding(house.rec, along, arcade[0].arcades)).toBe(false);
    const c = city([way]);
    c.addTile('t', [house] as never);
    expect(blocked(c, way.p)).toBe(0);
    expect(c.resolve(2, 0, 0.35, 0).hit).toBe(true);
    expect(c.resolve(18, 0, 0.35, 0).hit).toBe(true);
    const plan = passagePlanner([way as RoadRec], () => 0)([house.rec.p])!;
    expect(plan.opens[0][0]?.length).toBeGreaterThan(0);
    expect(plan.opens[0][2]?.length).toBeGreaterThan(0);
  });

  it('souběžné podloubí stěnu nevyřízne navíc k otvorům arkády', () => {
    const way = { id: 8, p: Float32Array.of(-4, 1.8, 24, 1.8), w: 2.5, t: 'footway', bp: 1 as const, arc: 1 as const };
    const placed = [{ ...house, rec: { ...house.rec, p: house.rec.p.slice() } }] as unknown as PlacedBuilding[];
    markArcades(placed, [way as RoadRec]);
    expect(placed[0].arcades?.length).toBeGreaterThan(0);
    const c = city([way]);
    c.addTile('t', placed as never, [way as RoadRec]);
    expect(c.resolve(10, 0, 0.35, 0).hit).toBe(false);
    expect(c.resolve(10, 1.8, 0.35, 0).hit).toBe(false);
    expect(placed[0].passage).toBeUndefined();
  });
});

describe('skutečné průchody označené jako podloubí', () => {
  const WAYS = [1214756460, 68129113, 136122213, 285659775];
  it('čtyři cesty z průzkumu kolizí jsou v ose průchozí', () => {
    const base = decodeBase(Uint8Array.from(readFileSync('public/data/world/base.bin')).buffer);
    const ways = base.passages.filter((r) => WAYS.includes(r.id));
    expect(ways).toHaveLength(4);
    const cuts = base.passages;
    const c = city(cuts);
    const files = readdirSync('public/data/world').filter((f) => /^t_/.test(f));
    const need = new Set<string>();
    for (const file of files) {
      const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/' + file)).buffer);
      if (ways.some((w) => {
        for (let k = 0; k < w.p.length; k += 2) if (tile.buildings.some((b) => b.p && pointMaybe(b.p, w.p[k], w.p[k + 1]))) return true;
        return false;
      })) need.add(file);
    }
    for (const file of need) {
      const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/' + file)).buffer);
      const placed = tile.buildings.map((rec) => ({ rec, base: 0, top: rec.h })) as PlacedBuilding[];
      markArcades(placed, tile.roads);
      const plan = passagePlanner([...cuts.filter(isBuildingPassage), ...ways], () => 0);
      for (const b of placed) {
        if (b.arcades || b.rec.minH || b.rec.h < 4.2) continue;
        const crossing = ways.filter((r) => arcadeCrossesBuilding(b.rec, r));
        b.passage = (crossing.length ? plan : passagePlanner(cuts.filter(isBuildingPassage), () => 0))([b.rec.p, ...(b.rec.holes ?? [])]);
      }
      c.addTile(file, placed as never, tile.roads);
    }
    for (const way of ways) expect(blocked(c, way.p), String(way.id)).toBe(0);
  });

  it('dům na Petříně s podloubím nedostane tunel a osa podloubí zůstane volná', () => {
    const base = decodeBase(Uint8Array.from(readFileSync('public/data/world/base.bin')).buffer);
    const arcadeRoads = base.passages.filter(isArcade);
    const affected: number[] = [];
    for (const file of readdirSync('public/data/world').filter((f) => /^t_/.test(f))) {
      const t = decodeTile(Uint8Array.from(readFileSync('public/data/world/' + file)).buffer);
      const houses = t.buildings.map((rec) => ({ rec, base: 0, top: rec.h })) as PlacedBuilding[];
      markArcades(houses, t.roads);
      for (const b of houses) if (b.arcades?.length && arcadeRoads.some((r) => arcadeCrossesBuilding(b.rec, r, b.arcades))) affected.push(b.rec.id);
    }
    expect(affected.sort((a, b) => a - b)).toEqual([74163, 85570]);
    const tile = decodeTile(Uint8Array.from(readFileSync('public/data/world/t_-3_-1.bin')).buffer);
    const placed = tile.buildings.map((rec) => ({ rec, base: 0, top: rec.h })) as PlacedBuilding[];
    markArcades(placed, tile.roads);
    for (const b of placed) {
      if (b.arcades || b.rec.minH || b.rec.h < 4.2) continue;
      const crossing = arcadeRoads.filter((r) => arcadeCrossesBuilding(b.rec, r));
      b.passage = (crossing.length ? passagePlanner([...base.passages.filter(isBuildingPassage), ...crossing], () => 0) : passagePlanner(base.passages.filter(isBuildingPassage), () => 0))([b.rec.p, ...(b.rec.holes ?? [])]);
    }
    const petrin = placed.find((b) => b.rec.id === 74163)!;
    expect(petrin.arcades?.length).toBeGreaterThan(0);
    expect(petrin.passage).toBeUndefined();
    const way = base.passages.find((r) => r.id === 136122213)!;
    const c = city(base.passages);
    c.addTile('t_-3_-1', placed as never, tile.roads);
    expect(blocked(c, way.p)).toBe(0);
    const other = placed.find((b) => b.rec.id === 85570)!;
    expect(other.arcades?.length).toBeGreaterThan(0);
    expect(other.passage).toBeUndefined();
    expect(blocked(c, base.passages.find((r) => r.id === 285659775)!.p)).toBe(0);
  });
});

function pointMaybe(p: ArrayLike<number>, x: number, z: number): boolean {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.length; i += 2) { minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]); minZ = Math.min(minZ, p[i + 1]); maxZ = Math.max(maxZ, p[i + 1]); }
  return x >= minX - 2 && x <= maxX + 2 && z >= minZ - 2 && z <= maxZ + 2;
}
