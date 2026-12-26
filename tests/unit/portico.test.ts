import { readFileSync } from 'node:fs';
import { decodeLod } from '../../src/data/worldCodec.mjs';
import { expect, it } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { castleBalconySolids, castleTriangles, toWorld } from '../../src/world/castle/castleMesh';
import { PORTICO, PORTICO_BACK } from '../../src/world/castle/porticoPlan';

it('pod portikem Ústavu je mezi dvojicemi sloupů volno až k průčelí', () => {
  const { deck, posts } = castleBalconySolids(PORTICO)!;
  expect(posts).toHaveLength(6);
  expect(deck!.underside).toBeGreaterThan(75);
  const tris = castleTriangles(PORTICO, false, [])!;
  // Spodní římsa uzavírá desku sama, druhá vodorovná plocha by ve stejné výšce blikala.
  const ceiling = tris.filter(t => t.n[1] < -0.99 && t.p[1] === deck!.underside);
  expect(ceiling).toHaveLength(15);
  expect(castleTriangles(PORTICO_BACK, false, [])).toBeUndefined();
  for (const { p } of posts) {
    expect(pointInRing((p[0] + p[4]) / 2, (p[1] + p[5]) / 2, deck!.p)).toBe(true);
    expect(tris.some(t => Math.hypot(t.p[0] - p[0], t.p[2] - p[1]) < 0.001)).toBe(true);
  }
  for (const sign of [-1, 1]) for (let d = 1.5; d < 4.8; d += 0.2) {
    const [x, z] = toWorld(144.5 - sign * 2 / Math.sqrt(13) * 2 - 3 / Math.sqrt(13) * d,
      27 + sign * 3 / Math.sqrt(13) * 2 - 2 / Math.sqrt(13) * d);
    expect(pointInRing(x, z, deck!.p)).toBe(true);
    expect(posts.some(post => pointInRing(x, z, post.p))).toBe(false);
  }
});

it('kolize zadní zdi sahá přesně k líci obou polí a dveří', () => {
  const [{ p }] = castleBalconySolids(PORTICO_BACK)!.posts;
  for (const x of [-3.1, 0, 3.1]) {
    const inside = (d: number) => pointInRing(...toWorld(144.5 - (2 * x + 3 * d) / Math.sqrt(13),
      27 + (3 * x - 2 * d) / Math.sqrt(13)), p);
    expect(inside(1.33)).toBe(true);
    expect(inside(1.35)).toBe(false);
  }
});

it('v dálce zůstane za šesti sloupy plná zeď a nad římsou půlstřecha', () => {
  const tile = decodeLod(readFileSync('public/data/world/lod.bin')).tiles.find(t => t.tx === -3 && t.tz === -1)!;
  const tris = tile.buildings.filter(b => b.id === 28649 || b.id === PORTICO).flatMap(b => castleTriangles(b.id, true, b.p) ?? []);
  const lower = tris.filter(t => t.p.includes(67) && t.p.includes(76.4));
  expect(lower).toHaveLength(14);
  expect(lower.filter(t => Math.max(t.p[2], t.p[5], t.p[8]) - Math.min(t.p[2], t.p[5], t.p[8]) > 10)).toHaveLength(2);
  expect(tris.filter(t => t.p.includes(79.6))).toHaveLength(6);
});

it('měděná půlstřecha pod znakem vede od římsy k vrcholu ve sklonu 18°', () => {
  const roof = castleTriangles(PORTICO, false, [])!.filter(t => t.p.includes(79.6));
  expect(roof).toHaveLength(16);
  for (const { p, n } of roof) {
    expect([p[1], p[4], p[7]].sort((a, b) => a - b)).toEqual([77.8, 77.8, 79.6]);
    expect(Math.acos(n[1]) * 180 / Math.PI).toBeCloseTo(18, 0);
  }
});

it('nad měděným lemem stojí koruna a oba štítonoši, v dálce se vynechají', () => {
  const tris = castleTriangles(PORTICO, false, [])!;
  const relief = tris.filter(t => t.p[1] > 78 && t.p[4] > 78 && t.p[7] > 78);
  const z = relief.flatMap(t => [t.p[2], t.p[5], t.p[8]]);
  expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(5);
  expect(Math.max(...relief.flatMap(t => [t.p[1], t.p[4], t.p[7]]))).toBeCloseTo(80.71);
  expect(castleTriangles(28649, true, [])!.some(t => t.p.includes(80.71))).toBe(false);
});
