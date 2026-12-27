import { readFileSync } from 'node:fs';
import { pointInRing } from '../../src/core/util';
import { expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { buildRoadTile, KIND } from '../../src/roads/roadGeometry';
import { pedestrianEnds } from '../../src/roads/crossingSpan';

const through = [{ p: [-20, 0, 0, 0, 20, 0], hw: 4 }];

it.each([
  [42099281, 141493831, 33757823],
  [42099280, 1089843748, 141493831],
])('dlažba %i sahá na obou stranách k vozovce, ale ne do ní', (id, west, east) => {
  const tile = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
  const way = (id: number) => tile.roads.find(r => r.id === id)!;
  const parts = buildRoadTile({
    rect: { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 },
    roads: [west, east, id].map(way),
    rails: [], way: () => undefined, junctions: new Map(), crossings: [], stops: [], height: () => 0,
  });
  const faces: number[][] = [];
  for (const q of parts) if (q) for (let k = 0; k < q.index.length; k += 3) {
    if ((Math.round(q.road[4 * q.index[k] + 3]) >> 8) !== KIND.pedestrian) continue;
    const face = [];
    for (let i = k; i < k + 3; i++) face.push(q.position[3 * q.index[i]], q.position[3 * q.index[i] + 2]);
    faces.push(face);
  }
  for (const road of [way(west), way(east)]) {
    // Metr a půl od uzlu na každé straně, 5 cm před a za skutečným okrajem pruhu.
    const p = road.p, i = road.id === west ? 0 : p.length - 2, j = i === 0 ? 2 : i - 2;
    const dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], len = Math.hypot(dx, dz);
    const x = p[i] + 1.5 * dx / len, z = p[i + 1] + 1.5 * dz / len;
    const paved = (d: number) => faces.some(f => pointInRing(x + dz / len * d, z - dx / len * d, f));
    const sign = Math.sign(dx);
    expect(paved(sign * (road.w / 2 - 0.05))).toBe(false);
    expect(paved(sign * (road.w / 2 + 0.05))).toBe(true);
  }
});

it('ořízne oba směry i roh šikmého ústí, vynechá spojku ležící celou v asfaltu', () => {
  expect(pedestrianEnds([0, 0, 0, 10], through, 3)).toEqual([[0, 4, 0, 10]]);
  expect(pedestrianEnds([0, 10, 0, 0], through, 3)).toEqual([[0, 10, 0, 4]]);
  expect(pedestrianEnds([0, 0, 2, 10], through, 3)[0][1]).toBeGreaterThan(4.5);
  expect(pedestrianEnds([0, 0, 0, 3], through, 3)).toEqual([]);
});

it('ponechá souběh, pokračování ulice i pěší plochu, která vozovku míjí', () => {
  for (const p of [[0, 0, 16, 0], [0, 1, 16, 1], [1, 0, 1, 10]]) expect(pedestrianEnds(p, through, 3)).toEqual([p]);
  const p = [0, 0, 0, 10];
  expect(pedestrianEnds(p, [{ p: [-20, 0, 0, 0], hw: 4 }], 3)).toEqual([p]);
});

it('u krátkého ústí zachová za rohem celou souběžnou část v obou směrech', () => {
  expect(pedestrianEnds([0, 0, 0, 2, 12, 2], through, 3)).toEqual([[0, 2, 12, 2]]);
  expect(pedestrianEnds([12, 2, 0, 2, 0, 0], through, 3)).toEqual([[12, 2, 0, 2]]);
});
