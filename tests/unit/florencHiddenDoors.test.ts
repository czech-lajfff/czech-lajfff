import { readFileSync } from 'node:fs';
import { Scene, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { Interiors } from '../../src/interiors/Interiors';
import type { Buildings } from '../../src/world/Buildings';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import type { LoadedTile, WorldStream } from '../../src/world/WorldStream';

const FOOD = 13970693440;
const HOST = 531416365;
const RUDOLFINUM = 1302407411;

function loadTile(tx: number, tz: number): LoadedTile {
  const data = decodeTile(new Uint8Array(readFileSync(`public/data/world/t_${tx}_${tz}.bin`)).buffer);
  return {
    key: `${tx},${tz}`,
    rect: { minX: tx * 500, maxX: tx * 500 + 500, minZ: tz * 500, maxZ: tz * 500 + 500 },
    data,
    infos: data.buildings.map((rec) => ({ rec })),
  } as unknown as LoadedTile;
}

function placesOn(tiles: LoadedTile[]): Places {
  const loaded = new Map(tiles.map((t) => [t.key, t]));
  const added: ((t: LoadedTile) => void)[] = [];
  const buildings = {
    infosNear: (x: number, z: number, r: number) => tiles.flatMap((t) => t.infos.filter((info) => {
      const p = info.rec.p;
      return Math.abs(p[0] - x) <= r + 300 && Math.abs(p[1] - z) <= r + 300;
    })),
  };
  const collision = {
    onAdded: [] as unknown[],
    groundAt: () => ({ y: 0, water: false }),
    freeSpot: (x: number, z: number) => ({ x, z }),
    resolve: () => ({ hit: false }),
  };
  const ctx = {
    collision, world: { tiles: loaded }, scene: new Scene(), player: { pos: new Vector3(), mode: 'foot' },
  } as unknown as GameCtx;
  const places = new Places(ctx, { custom: new Map() } as unknown as Interiors, buildings as unknown as Buildings,
    { manifest: {}, onTileLoaded: added, onTileUnloaded: [] } as unknown as WorldStream);
  for (const tile of tiles) for (const cb of added) cb(tile);
  return places;
}

it('občerstvení pod magistrálou na Florenci nemá dveře u skrytého pavilonu', () => {
  const tiles = [loadTile(1, -1), loadTile(2, -1), loadTile(3, -1), loadTile(2, -2), loadTile(2, 0)];
  const host = tiles[1].data.buildings.find((b) => b.id === HOST)!;
  expect(isHiddenBuilding(host)).toBe(true);
  const places = placesOn(tiles);
  const food = places.doors.find((d) => d.poi === FOOD);
  expect(food, 'dveře u domu, který nestojí').toBeUndefined();
});

it('sousední dlaždice skrytý pavilon k občerstvení nevrátí', () => {
  const tiles = [loadTile(2, 0), loadTile(2, -1), loadTile(1, -1), loadTile(3, -1), loadTile(2, -2)];
  const places = placesOn(tiles);
  expect(places.doors.find((d) => d.poi === FOOD)).toBeUndefined();
});

it('památka s vlastním modelem si dveře muzea nechá', () => {
  const tiles = [loadTile(-2, -1), loadTile(-1, -1), loadTile(0, -1), loadTile(-1, -2), loadTile(-1, 0)];
  const host = tiles[1].data.buildings.find((b) => b.id === 380044480)!;
  expect(isHiddenBuilding(host)).toBe(true);
  const places = placesOn(tiles);
  const museum = places.doors.find((d) => d.poi === RUDOLFINUM);
  expect(museum?.buildingId).toBe(380044480);
});

it('obchod u čerpací stanice na Proseku nemá dveře u skrytého obrysu ani u přístřešku', () => {
  const tiles = [loadTile(8, -4), loadTile(7, -4), loadTile(9, -4), loadTile(8, -5), loadTile(8, -3)];
  const outline = tiles[0].data.buildings.find((b) => b.id === 662624853)!;
  const canopy = tiles[0].data.buildings.find((b) => b.id === 662377632)!;
  expect(isHiddenBuilding(outline)).toBe(true);
  expect(isHiddenBuilding(canopy)).toBe(false);
  const places = placesOn(tiles);
  expect(places.doors.find((d) => d.poi === 6237778880), 'nabídka obchodu po skrytí stanice').toBeUndefined();
  expect(places.doors.filter((d) => d.buildingId === 662377632 || d.buildingId === 662624853 || d.buildingId === 114314602)).toEqual([]);
});

it('sousední dlaždice obchod na Proseku k přístřešku nevrátí', () => {
  const tiles = [loadTile(8, -3), loadTile(8, -4), loadTile(7, -4), loadTile(9, -4), loadTile(8, -5)];
  const places = placesOn(tiles);
  expect(places.doors.find((d) => d.poi === 6237778880)).toBeUndefined();
});
