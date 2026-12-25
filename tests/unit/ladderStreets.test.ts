import { expect, it } from 'vitest';
import { LadderSystem } from '../../src/climb/LadderSystem';
import type { GameCtx } from '../../src/core/ctx';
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
