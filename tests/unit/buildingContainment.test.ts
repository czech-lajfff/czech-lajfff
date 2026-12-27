import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import type { BuildingInfo } from '../../src/world/Buildings';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { passagePlanner } from '../../src/world/passagePlan';

function world(heightAt = (_x: number, _z: number) => 0, paths: number[][] = []) {
  const bbox = { minX: -1500, minZ: -1000, maxX: 1000, maxZ: 1000 };
  return new Collision({ bbox, heightAt, water: { pool: () => 0 } } as never,
    { walls: [], deckAt: () => null } as never, paths);
}
const box = (x: number, z: number, x1: number, z1: number) => Float32Array.of(x, z, x1, z, x1, z1, x, z1);
const house = (p: Float32Array, minH = 0): BuildingInfo => ({ rec: { id: 1, h: 12, p, minH }, base: 0, top: 12 });
const tile = (key: string) => decodeTile(readFileSync('public/data/world/t_' + key + '.bin')).buildings;

// Nezávisle: orientovaný počet obtočení (znaménko vektorového součinu), bez mřížky a pointInRing.
function winding(x: number, z: number, p: Float32Array) {
  let n = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const cross = (p[j] - p[i]) * (z - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i]);
    if (p[i + 1] <= z && p[j + 1] > z && cross > 0) n++;
    if (p[i + 1] > z && p[j + 1] <= z && cross < 0) n--;
  }
  return n !== 0;
}

it.each([
  [530531761, -964.18, 615.25, -545],
  [530531758, -976.42, 613.99, -570],
])('Říční (#631): celý dům %i přes řeku, nikoli jen bližší zeď', (id, x, z, mid) => {
  const rec = tile('-2_1').find(b => b.id === id)!;
  const c = world();
  c.addTile('a', [{ rec, base: 0, top: rec.h }]);
  expect(winding(x, z, rec.p)).toBe(false);
  expect(winding(mid, z, rec.p)).toBe(true);
  for (const reach of [0, 100, 120, 400, 500]) {
    expect(c.inside(x, z, .5, reach)).toBe(false);
    expect(c.inside(mid, z, .5, reach)).toBe(true);
  }
  expect(c.freeSpot(x, z, .35, 0)).toEqual({ x, z });
  expect(c.freeSpot(mid, z, .35, 0)).toBeNull();
});

it('hranice buněk i dlaždice, dlouhý dům, více děr, překryvy a duplicity téhož id', () => {
  const c = world(), a = house(box(-520, -20, 200, 80));
  a.rec.holes = [box(-500, 0, -485, 40), box(-480, 0, -460, 40)];
  c.addTile('-1,0', [a, a]);
  c.addTile('-2,0', [a, house(box(-497, 10, -490, 20))]);
  const check = () => {
    expect(c.inside(-500.01, 16, 0)).toBe(true);
    expect(c.inside(-499.99, 16, 0)).toBe(false);
    expect(c.inside(-512, 16, 0)).toBe(true);
    expect(c.inside(-470, 16, 0)).toBe(false);
  };
  check();
  expect(c.inside(-495, 16, 0)).toBe(true);
  c.removeTile('-2,0');
  check();
  expect(c.inside(-495, 16, 0)).toBe(false);
  c.addTile('-1,0', [house(box(1, 1, 9, 9))]);
  expect(c.inside(-512, 16, 0)).toBe(false);
  c.addSegs('-1,0', []);
  expect(c.inside(4, 4, 0)).toBe(false);
  c.addTile('-1,0', [a]);
  check();
  c.removeTile('-1,0');
  expect(c.segmentCount).toBe(0);
  expect(c.inside(-512, 16, 0)).toBe(false);
});

it('výškové vrstvy, tělo pod minH a odstranění části bez jediné úsečky', () => {
  const c = world(() => 7), p = box(-8, -8, 8, 8);
  c.addTile('a', [{ ...house(p, 4), base: 7, top: 19 }]);
  expect(c.freeSpot(0, 0, .35, 0)).toEqual({ x: 0, z: 0 });
  expect(c.inside(0, 0, 9.19)).toBe(false);
  expect(c.inside(0, 0, 9.21)).toBe(true);
  expect(c.inside(0, 0, 18.8)).toBe(true);
  expect(c.inside(0, 0, 18.81)).toBe(false);
  c.removeTile('a');
  expect(c.inside(0, 0, 11)).toBe(false);
  c.addTile('a', [{ ...house(p, 2), base: 7, top: 19 }]);
  expect(c.inside(0, 0, 7)).toBe(false);
  expect(c.freeSpot(0, 0, .35, 0)).toBeNull();
  c.addTile('a', [{ ...house(p, 2.4), base: 7, top: 19 }]);
  expect(c.freeSpot(0, 0, .35, 0)).toEqual({ x: 0, z: 0 });
  expect(c.resolve(7.9, 0, .35, 7).hit).toBe(false);
  expect(c.resolve(7.9, 0, .35, 8).hit).toBe(true);
});

it('otvor jen v dotčené části, nikoli v sousedovi, nad nadpražím ani podél celé vyříznuté stěny', () => {
  const line = [-2, 6, 12, 6, 22, 6], b = house(box(0, 0, 20, 20));
  const plan = passagePlanner([{ id: 1, p: Float32Array.from(line), w: 3, t: 'footway' }], () => 0)([b.rec.p]);
  expect(plan).toBeDefined();
  for (const passage of [plan, undefined]) {
    const c = world(() => 0, [line]);
    c.addTile('a', [{ ...b, passage }]);
    expect(c.freeSpot(10, 6, .35, 0)).toEqual({ x: 10, z: 6 });
    expect(c.inside(10, 6, 4)).toBe(true);
    expect(c.inside(10, 10, 0)).toBe(true);
    expect(c.inside(-5, 10, 0)).toBe(false);
    c.addTile('b', [house(box(8, 4, 12, 8), 2)]);
    expect(c.inside(10, 6, 1)).toBe(true);
  }
});

it('dynamická úsečka není budova, přesto zastaví freeSpot; po odebrání nezůstane', () => {
  const c = world();
  c.addSegs('garden', [{ ax: .1, az: -1, bx: .1, bz: 1, base: 0, top: 1, id: 1 }]);
  expect(c.inside(0, 0, .5)).toBe(false);
  expect(c.freeSpot(0, 0, .35, 0)).toBeNull();
  c.removeTile('garden');
  expect(c.freeSpot(0, 0, .35, 0)).toEqual({ x: 0, z: 0 });
});

preparedTest('Praha 1: úplné obrysy s výškami proti nezávislé referenci', 4, function* () {
  const dem = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const height = (x: number, z: number) => sampleHeight(dem, x, z), c = world(height);
  const all: BuildingInfo[] = [];
  // Izolace půdorysů bez os průchodů, podloubí a hradeb; herní kombinace ověřuje prohlížeč.
  for (const key of ['-2_1', '-2_-1', '-1_0', '0_0']) {
    const list = tile(key).filter(b => b.t !== 'city_wall' && b.h >= 2.2 && !isHiddenBuilding(b)).map(rec => {
      const levels = [];
      for (let i = 0; i < rec.p.length; i += 2) levels.push(height(rec.p[i], rec.p[i + 1]));
      return { rec, base: Math.min(...levels), top: Math.max(...levels) + rec.h };
    });
    c.addTile(key, list);
    all.push(...list);
  }
  const errors = [];
  let inside = 0;
  for (const [cx, cz] of [[-965, 615], [-760, -400], [-20, 375], [10, 10]]) {
    yield;
    for (let i = -10; i < 10; i++) for (let j = -10; j < 10; j++) {
      const x = cx + i * 4 + .137, z = cz + j * 4 + .253;
      for (const dy of [.5, 8, 20]) {
        const y = height(x, z) + dy;
        const expected = all.some(({ rec, base, top }) => {
          const bottom = base + (rec.minH || -3);
          return bottom < top && y >= bottom - 1.8 && y <= top - .2 && winding(x, z, rec.p)
            && !rec.holes?.some(h => winding(x, z, h));
        });
        if (expected) inside++;
        if (expected !== c.inside(x, z, y)) errors.push({ x, z, y, expected });
      }
    }
  }
  console.log({ domy: all.length, uvnitř: inside, falešněUvnitř: errors.filter(e => !e.expected).length,
    falešněVenku: errors.filter(e => e.expected).length });
  expect(errors.slice(0, 5)).toEqual([]);
});

it('freeSpot zkouší obrys i překážky v úrovni výstupu, ne dole pod deskou', () => {
  const c = world();
  c.bridges.deckAt = () => 15;
  const p = box(-5, -5, 5, 5);
  c.addTile('pod', [house(p)]);
  expect(c.freeSpot(0, 0, .35, 0)).toEqual({ x: 0, z: 0 });
  c.addTile('nad', [{ base: 0, rec: { id: 2, h: 20, p, minH: 16 }, top: 20 }]);
  expect(c.freeSpot(0, 0, .35, 0)).toBeNull();
  c.removeTile('nad');
  c.addSegs('zabradli', [{ ax: .1, az: -1, bx: .1, bz: 1, base: 15, top: 16, id: -1 }]);
  expect(c.freeSpot(0, 0, .35, 0)).toBeNull();
});

it('podloubí obráceného obrysu: otevřená část jen po zadní zeď a pod klenbou', () => {
  const c = world();
  const b = house(Float32Array.of(0, 0, 0, 20, 20, 20, 20, 0));
  b.arcades = [{ edge: 0, t0: 3, t1: 17, depth: 3 }];
  c.addTile('a', [b]);
  expect(c.inside(1, 10, .5)).toBe(false);
  expect(c.inside(1, 1, .5)).toBe(true);
  expect(c.inside(4, 10, .5)).toBe(true);
  expect(c.inside(1, 10, 2)).toBe(true);
  expect(c.inside(-20, 10, .5)).toBe(false);
});
