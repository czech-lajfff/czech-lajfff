import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LadderSystem } from '../../src/climb/LadderSystem';
import { clamp } from '../../src/core/util';
import type { GameCtx } from '../../src/core/ctx';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import type { BuildingInfo } from '../../src/world/Buildings';

// Dům u hranice dlaždic: ulice před průčelím leží až v sousední dlaždici.
const house = { rec: { id: 7, p: [470, 100, 495, 100, 495, 118, 470, 118], h: 12, t: 'yes' }, base: 0, top: 12 } as unknown as BuildingInfo;

function setup(exists: string[]) {
  const tile = { infos: [], data: { roads: [] } }, tiles = new Map<string, unknown>([['0,0', tile]]), loaded: (() => void)[] = [];
  let asked = 0;
  const ctx = {
    outdoors: true, camera: { position: { x: 480, y: 2, z: 110 } },
    collision: { buildingSurfaceAt: () => { asked++; return undefined; }, inside: () => false },
    terrain: { heightAt: () => { asked++; return 0; }, isWater: (_x: number, z: number) => z > 118 },
    world: {
      manifest: { tileSize: 500 }, tiles, onTileLoaded: loaded, onTileUnloaded: [],
      has: (x: number, z: number) => exists.includes(`${Math.floor(x / 500)},${Math.floor(z / 500)}`),
    },
  } as unknown as GameCtx;
  const system = new LadderSystem(ctx, { infosNear: () => [house] }) as unknown as { scan(): void; planned: WeakMap<BuildingInfo, unknown> };
  return { system, tiles, tile, loaded, asked: () => asked };
}

it('dům u okraje počká na sousední dlaždici a po jejím načtení se naplánuje', () => {
  const { system, tiles, tile, loaded, asked } = setup(['0,0', '1,0']);
  system.scan();
  expect(system.planned.has(house)).toBe(false);
  expect(asked()).toBe(0);
  tiles.set('1,0', tile);
  loaded.forEach((fn) => fn());
  system.scan();
  expect(system.planned.has(house)).toBe(true);
});

it('na okraji mapy na neexistující dlaždici nečeká', () => {
  const { system } = setup(['0,0']);
  system.scan();
  expect(system.planned.has(house)).toBe(true);
});

it('okap, žebřík ani lešení nestojí na průčelí nad vodou', () => {
  const { system } = setup(['0,0']);
  const overWater = (c: object) => (system as unknown as { overWater(c: object): boolean }).overWater(c);
  // voda začíná těsně za jižním průčelím z = 118
  expect(overWater({ kind: 'ladder', x: 480, z: 118, nx: 0, nz: 1 })).toBe(true);
  expect(overWater({ kind: 'ladder', x: 480, z: 100, nx: 0, nz: -1 })).toBe(false);
  // lešení u nároží: ve vodě je jen jeho vzdálenější konec
  expect(overWater({ kind: 'scaffold', x: 495, z: 116, nx: 1, nz: 0, length: 6 })).toBe(false);
  expect(overWater({ kind: 'scaffold', x: 470, z: 116, nx: -1, nz: 0, length: 6 })).toBe(true);
});

it('mřížka ulic v onStreet vrací stejný výsledek jako původní průchod všech silnic a streetsReady neopakuje dotazy na stejnou dlaždici', () => {
  const NOT_STREETS = new Set(['service', 'footway', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'corridor']);
  const roads: RoadRec[] = decodeTile(readFileSync('public/data/world/t_0_0.bin')).roads;
  const nearLine = (p: ArrayLike<number>, x: number, z: number, r: number) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
      const t = clamp(((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      if (Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz) < r) return true;
    }
    return false;
  };
  const brute = (x: number, z: number) => roads.some((r) => !r.tunnel && !r.bridge && !NOT_STREETS.has(r.t) && nearLine(r.p, x, z, r.w / 2));
  let tileChecks = 0;
  const baseTiles = new Map([['0,0', { infos: [], data: { roads } }]]);
  const tiles = {
    get: (k: string) => baseTiles.get(k),
    has: (k: string) => { tileChecks++; return baseTiles.has(k); },
  };
  const ctx = {
    outdoors: true, camera: { position: { x: 100, y: 2, z: 100 } },
    collision: { buildingSurfaceAt: () => undefined, inside: () => false },
    terrain: { heightAt: () => 0, isWater: () => false },
    world: { manifest: { tileSize: 500 }, tiles, onTileLoaded: [], onTileUnloaded: [], has: () => true },
  } as unknown as GameCtx;
  const sys = new LadderSystem(ctx, { infosNear: () => [] }) as unknown as {
    onStreet(x: number, z: number): boolean;
    streetsReady(p: ArrayLike<number>): boolean;
  };
  let hits = 0, misses = 0;
  for (let x = 20; x < 480; x += 25) for (let z = 20; z < 480; z += 25) {
    const got = sys.onStreet(x, z);
    expect(got).toBe(brute(x, z));
    if (got) hits++; else misses++;
  }
  expect(hits).toBeGreaterThan(0);
  expect(misses).toBeGreaterThan(0);
  expect(sys.streetsReady([100, 100, 120, 100, 120, 120, 100, 120])).toBe(true);
  expect(tileChecks).toBe(1);
});
