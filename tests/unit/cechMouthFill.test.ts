// Výplň ulice se na hranici ústí Čechova mostu rozřízne: dovnitř ústí nezasáhne, část vně zůstane.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { edgeOutsideCechMouth, outsideCechMouth } from '../../src/roads/cechSett';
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
const deck = () => 11.4, level = () => 11.4;
// šikmá hrana ústí: z = -699 - (x + 349) * 8 / 17, dovnitř (k mostu) je větší z

describe('ústí Čechova mostu a výplň ulice', () => {
  it('obdélník i okraj přes hranici rozřízne a vnější část nechá', () => {
    const pieces = outsideCechMouth([[-343, -703], [-343, -700], [-341, -700], [-341, -703]], level, deck)!;
    const area = pieces.reduce((sum, p) => sum + Math.abs(p.reduce((s, [x, z], k) => s + x * p[(k + 1) % p.length][1] - p[(k + 1) % p.length][0] * z, 0)) / 2, 0);
    // vně ústí zůstane pruh nad šikmou hranou: šířka 2 m krát hloubka u středu x = -342
    expect(area).toBeCloseTo(2 * (-699 - (-342 + 349) * 8 / 17 + 703), 3);
    const [[a, b]] = edgeOutsideCechMouth([-342, -704], [-342, -700], level, deck)!;
    expect(a).toEqual([-342, -704]);
    expect(b[1]).toBeCloseTo(-699 - 7 * 8 / 17, 6);
    expect(outsideCechMouth([[-360, -703], [-360, -700], [-358, -700], [-358, -703]], level, deck)).toBeNull();
    expect(outsideCechMouth([[-343, -701], [-343, -700], [-341, -700], [-341, -701]], level, deck)).toEqual([]);
    expect(outsideCechMouth([[-343, -701], [-343, -700], [-341, -700], [-341, -701]], () => 4, deck)).toBeNull();
  });

  it('obdélník výplně s jedním rohem v ústí nezmizí celý', () => {
    const base = decodeBase(unpackWorldSync(read('world/base.bin'))), grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
    fitStartTerrain(grid, base);
    levelStreetGround(grid);
    const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
    const geo = new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(unpackWorldSync(read('world/t_-1_-2.bin'))), grid, new Bridges(base, terrain).cech!.deckAt);
    // bod vně ústí v obdélníku x -336 až -335, z -706 až -705; výplň ulice má na rozdíl od ostatních vrstev u v desetinách metru
    const x = -335.8, z = -705.9;
    const covered = geo.some((g) => !!g && Array.from({ length: g.index.length / 3 }, (_, t) => [g.index[3 * t], g.index[3 * t + 1], g.index[3 * t + 2]]).some((ids) => {
      if (!ids.every((i) => g.road[4 * i + 2] === 50 && g.road[4 * i] >= 0 && g.road[4 * i] <= 10)) return false;
      const [[ax, az], [bx, bz], [cx, cz]] = ids.map((i) => [g.position[3 * i], g.position[3 * i + 2]]);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      return u >= 0 && v >= 0 && u + v <= 1;
    }));
    expect(covered).toBe(true);
  }, 120_000);
});
