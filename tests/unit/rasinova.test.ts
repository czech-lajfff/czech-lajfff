import { expect, it } from 'vitest';
import { addPromenade, promenadeLevels, quayProfile, vaultWall, type Span } from '../../src/world/promenades';
import { Collision, type Seg } from '../../src/world/Collision';
import { coversLowerRoad, outsideLowerRoad } from '../../src/world/masarykLowerRoad';
import { buildRoadTile } from '../../src/roads/roadGeometry';

const vertex = (z: number) => ({ x: -545, z, nx: 1, nz: 0, s: z });
const span = (l: number, r: number): Span => ({ a: vertex(l), b: vertex(r), width: 13 });

it('vede líc podle zaměřené zdi a do stávajícího profilu se vrací před patou sjezdu', () => {
  const atWall = { ...vertex(1760), x: -536.85 };
  expect(atWall.x + quayProfile(atWall, 13).front).toBeCloseTo(-526.17, 3);
  expect(quayProfile(vertex(1800), 13)).toEqual({ front: 13, back: 20, rise: 0 });
  expect(quayProfile(vertex(1680), 3)).toEqual({ front: 3, back: 10, rise: 0 });
});

it('pokládá dolní dlažbu u kobek na zaměřenou výšku nad vodou', () => {
  const terrain = { waterLevelAt: () => 2.45, heightAt: () => 6.7 };
  const at = (z: number) => promenadeLevels(vertex(z), 13, terrain);
  expect(at(1705)).toEqual({ wl: 2.45, outer: 2.78, inner: 2.95 });
  expect(at(1860)).toEqual({ wl: 2.45, outer: 3.1, inner: 3.26 });
  expect(at(1990).inner).toBeGreaterThan(6.7);
});

it('pod kobkami a u severních schodů nekreslí druhou pěší vrstvu nad náplavkou', () => {
  const vaultPath = [-536, 1696, -533, 1705, -532, 1710];
  const lowerLanding = [-549, 1528.5, -545, 1528.8];
  const northPromenade = [-549, 1505, -550, 1485];
  expect(outsideLowerRoad(938201517, vaultPath)).toEqual([]);
  expect(outsideLowerRoad(168680243, lowerLanding)).toEqual([]);
  expect(outsideLowerRoad(138244928, northPromenade)).toEqual([[-549.5, 1495, -550, 1485]]);
  expect([938201517, 168680243, 138244928].every(coversLowerRoad)).toBe(true);
  expect(outsideLowerRoad(168680248, lowerLanding)).toEqual([lowerLanding]);
});

it('obslužná větev před kobkami používá dlažbu náplavky i v geometrii vozovky', () => {
  const build = (id: number) => buildRoadTile({
    rect: { minX: -1000, minZ: 1500, maxX: -500, maxZ: 2000 },
    roads: [{ id, t: 'service', w: 4, p: Float32Array.of(-532.8, 1730.5, -537.6, 1730.8, -538.6, 1723.8) }],
    rails: [], platforms: [], crossings: [], stops: [], way: () => undefined, junctions: new Map(),
    height: (x) => 5 + (x + 532.8) * 0.25,
  }).some(g => g?.index.length);
  expect(build(1019534490)).toBe(false);
  expect(build(-1)).toBe(true);
});

it('stání patří jediné sekci a plavidlo zůstává u břehu', () => {
  const submerged = (s: Span) => {
    const col = { terrain: { waterLevelAt: () => 2.45, heightAt: () => 3 } } as unknown as Collision;
    const points: number[][] = [];
    const walls: Seg[] = [];
    addPromenade(
      s,
      col,
      8,
      8,
      (q) => {
        // Trup protíná hladinu; kamenná hrana promenády nikoli v řece.
        if (q.some(([x, y]) => x < -546.5 && y < 2.45)) points.push(...q);
      },
      () => {}, walls
    );
    expect(walls).toHaveLength(points.length ? 7 : 0);
    for (const [i, edge] of walls.entries()) {
      const next = walls[(i + 1) % walls.length];
      expect([edge.bx, edge.bz]).toEqual([next.ax, next.az]);
      expect(edge.base).toBeLessThan(2.45);
      expect(edge.top).toBeGreaterThan(2.45);
    }
    return points;
  };
  expect(submerged(span(1640, 1649.21))).toHaveLength(0);
  const hull = submerged(span(1649.21, 1660));
  expect(hull.length).toBeGreaterThan(0);
  for (const [x] of hull) {
    expect(x).toBeLessThan(-546);
    expect(x).toBeGreaterThan(-554);
  }
});

it('klenba přechází přes spoj dílů beze švu v ostění i výplni', () => {
  const seam = 1687.66;
  const edge = (l: number, r: number) => {
    const points = new Set<string>();
    vaultWall(
      vertex(l),
      vertex(r),
      (t, d, h) => [d, 8 + h, l + (r - l) * t],
      2,
      2,
      3,
      3,
      (q) => {
        for (const [d, y, z] of q) if (Math.abs(z - seam) < 1e-6) points.add(d.toFixed(2) + ':' + y.toFixed(2));
      }
    );
    return points;
  };
  const shared = edge(seam - 4, seam);
  expect(shared.size).toBeGreaterThan(3);
  expect(edge(seam, seam + 4)).toEqual(shared);
});

it('klenba si po snížení dlažby zachová výšku otvoru', () => {
  const center = 1687.66;
  const crest = (floor: number) => {
    const heights: number[] = [];
    vaultWall(vertex(center - 4), vertex(center + 4), (t, d, h) => [d, 12 + h, center - 4 + t * 8],
      2, 2, floor, floor, (q) => {
        for (const [d, y, z] of q) if (d === 0 && Math.abs(z - center) < 1e-6) heights.push(y);
      });
    return Math.min(...heights);
  };
  expect(crest(6.7) - 6.7).toBeCloseTo(4.51);
  expect(crest(2.95) - 2.95).toBeCloseTo(4.51);
});

it('říční hrana sjezdu má zábradlí ve sklonu rampy, dolní náplavka zůstává otevřená', () => {
  const col = { terrain: { waterLevelAt: () => 2.45, heightAt: () => 3 } } as unknown as Collision;
  const walls: Seg[] = [], paving: number[][] = [], rails: number[][] = [];
  const s = { ...span(1800, 1810), access: { toe: 1880, head: 1769, steps: 0 } };
  addPromenade(s, col, 8, 8, (q, _c, uv, _near, setts) => {
    if (setts) paving.push(uv!);
    if (!uv && q.every(([x]) => Math.abs(x + 536.6) < 0.001)) rails.push(...q);
  }, () => {}, walls);
  expect(paving).toHaveLength(2);
  for (const uv of paving) expect(10 / (uv[2] - uv[0]) / 4).toBeCloseTo(0.155);
  expect(4.6 / (paving[1][5] - paving[1][1]) / 2).toBeCloseTo(0.155);
  expect(walls).toHaveLength(1);
  const [guard] = walls;
  expect(guard.ax).toBeCloseTo(-536.6);
  expect(guard.topB!).toBeLessThan(guard.top);
  const scene = new Collision({
    bbox: { minX: -600, minZ: 1700, maxX: -400, maxZ: 1900 }, heightAt: () => 3, water: { pool: () => 0 },
  } as never, { walls: [], deckAt: () => null } as never);
  scene.addSegs('sjezd', walls);
  const y = guard.topB! + 0.04, x = guard.ax + 0.1;
  for (const [z, hit] of [[1800.1, true], [1809.9, false]] as const) {
    expect(scene.resolve(x, z, 0.35, y).hit).toBe(hit);
    expect(scene.resolve(x, z, 0.35, y, 1.8, undefined, false, true).hit).toBe(hit);
    expect(scene.blocksExit({ x: x - 1, y, z }, { x: x + 1, y, z })).toBe(hit);
    const query = scene.walkClearSteps(x, z, 0.35, y);
    let result = query.next();
    while (!result.done) result = query.next();
    expect(result.value).toBe(!hit);
  }
  for (const [z, y] of [[1800, guard.top], [1810, guard.topB!]])
    expect(rails.some(p => p[2] === z && Math.abs(p[1] - y) < 0.001)).toBe(true);
});
