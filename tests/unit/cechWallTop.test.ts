// Severní předmostí Čechova mostu: líc zídky pod okrajem vozovky nesmí vyčnívat nad povrch mostovky vedle (světlá linka
// podél hrany chodníku).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const json = (file: string) => JSON.parse(read(file).toString());

const base = decodeBase(unpackWorldSync(read('world/base.bin')));
const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
const deck = new Bridges(base, terrain).cech!.deckAt;
const geo = new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(unpackWorldSync(read('world/t_-1_-2.bin'))), grid, deck);

it('čelo zídky nekouká nad mostovku', () => {
  const proud: string[] = [];
  let faces = 0;
  for (const g of geo) if (g)
    for (const i of g.index) {
      // líc kamenné zdi (WALL_FACE)
      const code = g.road[4 * i + 3];
      if (((code >> 8) & 15) !== 2 || !(code & 8) || g.road[4 * i] >= -0.5) continue;
      const [x, y, z] = [g.position[3 * i], g.position[3 * i + 1], g.position[3 * i + 2]], d = deck(x, z);
      if (d === null || x < -365 || x > -345 || z < -700 || z > -692) continue;
      faces++;
      if (y > d && y < d + 0.12) proud.push(`${x.toFixed(2)},${z.toFixed(2)} ${(y - d).toFixed(3)}`);
    }
  expect(faces).toBeGreaterThan(0);
  expect(proud).toEqual([]);
}, 120_000);

it('výplň na mostovce leží aspoň centimetr pod cyklostezkou (jinak jí probleskuje čárkovaná linka)', () => {
  const heights = (x: number, z: number, color: number) => {
    const out: number[] = [];
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
      const ids = [g.index[i], g.index[i + 1], g.index[i + 2]];
      if (g.color[3 * ids[0]] !== color) continue;
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = ids.flatMap((j) => [g.position[3 * j], g.position[3 * j + 1], g.position[3 * j + 2]]);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (Math.abs(d) > 1e-9 && u >= 0 && v >= 0 && u + v <= 1) out.push(u * ay + v * by + (1 - u - v) * cy);
    }
    return out;
  };
  const fill = Math.max(...heights(-322.17, -730.69, 0x51)), cycleway = Math.max(...heights(-322.17, -730.69, 0x7a));
  expect(cycleway - fill).toBeGreaterThan(0.01);
});
