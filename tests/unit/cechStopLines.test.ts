// Stopčáry u obou konců Čechova mostu končí u obrubníku: vozovka mostu je užší než cesty v dopravním grafu.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { prepareCech } from '../../src/world/historicBridgeLayout';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);

describe('stopčáry u Čechova mostu', () => {
  const ends = [{ x: -330, z: -691 }, { x: -270, z: -532 }];
  const points: [number, number][] = [];
  let roadAt: (x: number, z: number) => boolean | null;
  beforeAll(() => {
    const base = decodeBase(unpackWorldSync(read('world/base.bin')));
    const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
    fitStartTerrain(grid, base);
    levelStreetGround(grid);
    const cech = prepareCech(base, grid)!;
    roadAt = cech.deckAt.roadAt!;
    const geo = new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(unpackWorldSync(read('world/t_-1_-2.bin'))), grid, cech.deckAt);
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
      if (g.road[4 * g.index[i] + 3] >> 8 !== KIND.stopline) continue;
      for (let k = 0; k < 3; k++) points.push([g.position[3 * g.index[i + k]], g.position[3 * g.index[i + k] + 2]]);
    }
  }, 60_000);

  it('na obou koncích zůstanou a žádná nepřesahuje na chodník', () => {
    for (const end of ends) expect(points.filter(([x, z]) => Math.hypot(x - end.x, z - end.z) < 8).length).toBeGreaterThan(0);
    // rezerva 6 cm: čára končí přesně na obrubníku
    const off = points.filter(([x, z]) => [[0, 0], [0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]].every(([dx, dz]) => roadAt(x + dx, z + dz) === false));
    expect(off).toEqual([]);
  });
});
