import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import * as profiles from '../../src/world/deckProfiles';
import { levelStreetGround } from '../../src/world/streetLevels';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const world = decodeBase(readFileSync('public/data/world/base.bin'));
const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
fitStartTerrain(grid, world);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges(world, terrain);
const collision = new Collision(terrain, bridges);
const axis = id => profiles.profiledAxis(id, world.bridges.find(r => r.id === id).p);

it.each([
  [592437668, -831.873, 4334.968, -.469996, -.882669],
  [1327925751, 3742.322, 5314.199, .993495, .113875],
])('podjezd %i v celé šířce v obou směrech', (id, x, z, u, v) => {
  let min = Infinity;
  for (const dir of [-1, 1]) for (let k = -14; k <= 14; k++) {
    let count = 0, previous;
    for (let i = -16; i <= 16; i++) {
      const X = x + dir * i * u / 2 - k * v / 2, Z = z + dir * i * v / 2 + k * u / 2;
      const road = collision.groundAt(X, Z, previous ?? terrain.heightAt(X, Z) + .3);
      if (previous !== undefined) expect(Math.abs(road.y - previous)).toBeLessThan(.25);
      previous = road.y;
      expect(road.bridge).toBe(false);
      const deck = bridges.deckAt(X, Z);
      if (deck === null) continue;
      count++;
      min = Math.min(min, deck - 1.4 - road.y);
    }
    expect(count).toBeGreaterThan(0);
  }
  console.log(id, min);
  expect(min).toBeGreaterThan(4);
});

it.each([27792986, 23022970])('plynulý průjezd po mostě %i v obou směrech', id => {
  const p = axis(id);
  if (id === 23022970) p.push(...axis(23687977).slice(2));
  const points = [];
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], n = Math.ceil(Math.hypot(dx, dz) * 4);
    for (let j = 0; j < n; j++) points.push([p[i - 2] + dx * j / n, p[i - 1] + dz * j / n]);
  }
  points.push(p.slice(-2));
  for (const path of [points, [...points].reverse()]) {
    let y = terrain.heightAt(...path[0]);
    for (const [x, z] of path) {
      const h = collision.groundAt(x, z, y);
      expect(h.bridge, [x, z, y, h.y].join()).toBe(true);
      expect(Math.abs(h.y - y), [x, z, y, h.y].join()).toBeLessThan(.12);
      y = h.y;
    }
    expect(y).toBeCloseTo(terrain.heightAt(...path.at(-1)), 2);
  }
});

it('profil nezasahuje do jiných mostů ani kolejí', () => {
  // Porovnej skutečné segmenty se stavem bez těchto tří profilů.
  // Případné další opravy ve společné mapě zůstanou v obou průchodech.
  const ids = new Set([27792986, 23022970, 23687977]);
  const { profiledAxis, applyDeckProfile } = profiles;
  vi.spyOn(profiles, 'profiledAxis').mockImplementation((id, p) => ids.has(id) ? undefined : profiledAxis(id, p));
  vi.spyOn(profiles, 'applyDeckProfile').mockImplementation((id, h, g) => {
    if (!ids.has(id)) applyDeckProfile(id, h, g);
  });
  try {
    const before = new Bridges(world, terrain);
    const segments = b => [...new Set([...b.grid.values()].flat())];
    const original = segments(before);
    const changed = new Set([...ids].map(id => {
      const { p } = world.bridges.find(r => r.id === id);
      return original.find(s => s.ax === p[0] && s.az === p[1] && s.bx === p[2] && s.bz === p[3])?.way;
    }));
    expect(changed.size).toBe(3);
    expect(changed.has(undefined)).toBe(false);
    const rest = list => list.filter(s => !changed.has(s.way))
      .map(s => [s.way, s.rail, s.ax, s.az, s.bx, s.bz, s.ha, s.hb, s.hw]);
    expect(rest(segments(bridges))).toEqual(rest(original));
  } finally {
    vi.restoreAllMocks();
  }
}, 30000);
