import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it } from 'vitest';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { GameTime } from '../../src/core/GameTime';
import { decodeBase, decodeTerrain, decodeTile, tileKey } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { footingOf } from '../../src/world/footing';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { WorldStream } from '../../src/world/WorldStream';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

it('okraj silnice zasahující do masky řeky neskryje korunu nábřeží ani most nad sebou', () => {
  const read = (f: string) => readFileSync('public/data/' + f);
  const base = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  const collision = new Collision(terrain, bridges);
  cutQuays(quays, terrain, bridges);
  const world = { base, onTileLoaded: [] as ((t: { key: string }) => void)[], onTileUnloaded: [] as ((t: { key: string }) => void)[] };
  const banks = new Embankments(world as unknown as WorldStream, new Scene(), collision, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);
  const ri = new RoadIndex(readRoads());
  for (const [tx, tz] of [[-1, -2], [0, -2]]) {
    const key = tileKey(tx, tz);
    const tile = decodeTile(read(`world/t_${tx}_${tz}.bin`));
    const geo = ri.build(tile, grid);
    collision.setRaisedRoads(key, raisedOf(geo), { minX: tx * 500, minZ: tz * 500, maxX: (tx + 1) * 500, maxZ: (tz + 1) * 500 });
    collision.setFooting(key, footingOf(geo));
    collision.setBanks(key, banksOf(geo));
    for (const cb of new Set(world.onTileLoaded)) cb({ key });
  }
  while (banks.refresh()) { /* dopočítání sousedních ulic */ }

  // 193272699 a 141493852 u Dvořákova nábřeží: dříve groundAt vracel předčasně nízkou vozovku 0,44–1,04 m místo koruny 4,48–5,57 m.
  for (const [x, z, hint, expected] of [
    [-95.61, -765.18, 4.78, 4.482],
    [-100.06, -764.55, 6.11, 5.571],
    [-96.37, -765.44, 4.78, 4.482],
  ] as const) {
    const g = collision.groundAt(x, z, hint);
    expect(g.water).toBe(false);
    expect(g.y).toBeCloseTo(expected, 2);
  }
}, 30_000);
