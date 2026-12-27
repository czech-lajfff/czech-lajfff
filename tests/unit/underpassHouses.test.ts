import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { Bridges } from '../../src/world/Bridges';
import { fitKnownBuildings } from '../../src/world/knownBuildings';
import { isHiddenBuilding, UNDERPASS_HIDDEN_DOORS } from '../../src/world/landmarkRules';
import { RiverMask } from '../../src/world/river';
import { highFoot } from '../../src/world/roofHeights';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { areaOf, worldNear } from '../lib/worldNear';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => new Uint8Array(readFileSync(`public/data/${file}`)).buffer;
/** stejná tloušťka desky jako Collision.DECK_SLAB */
const DECK_SLAB = 1.4;

// Terén s korytem se na pomalém runneru připravuje přes pět sekund, proto patří k načtení souboru.
const world = decodeBase(read('world/base.bin'));
const grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, world);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);

it('skryté stavby pod mostovkou mají společný seznam dveří, ostatní kandidáti zůstanou', () => {
  expect([...UNDERPASS_HIDDEN_DOORS].sort((a, b) => a - b)).toEqual([
    114314602, 531416365, 531416368, 531416370, 662624853,
  ]);

  const prosek = decodeTile(read('world/t_8_-4.bin'));
  const outline = prosek.buildings.find((b) => b.id === 662624853)!;
  expect(isHiddenBuilding(outline)).toBe(true);
  expect(isHiddenBuilding({ ...outline, p: [0, 0, 1, 0, 1, 1] })).toBe(false);
  const lod = decodeLod(read('world/lod.bin'));
  const far = lod.tiles.find((t) => t.tx === 8 && t.tz === -4)!.buildings.find((b) => b.id === 662624853);
  expect(far && isHiddenBuilding(far)).toBe(true);

  const bulhar = decodeTile(read('world/t_2_0.bin')).buildings.find((b) => b.id === 1132256433)!;
  expect(isHiddenBuilding(bulhar)).toBe(false);
  expect(isHiddenBuilding(decodeTile(read('world/t_11_5.bin')).buildings.find((b) => b.id === 989558653)!)).toBe(false);
  expect(isHiddenBuilding(decodeTile(read('world/t_8_-7.bin')).buildings.find((b) => b.id === 62173428)!)).toBe(false);
});

it('dům U Bulhara má po opravě jedno podlaží a plochou střechu i ve vzdáleném bloku', () => {
  const tile = decodeTile(read('world/t_2_0.bin'));
  const house = tile.buildings.find((b) => b.id === 1132256433)!;
  expect(house.h).toBe(7.6);
  fitKnownBuildings(tile.buildings);
  expect(house).toMatchObject({ h: 3.4, roof: 'flat', t: 'civic' });
  expect(isHiddenBuilding(house)).toBe(false);

  const lod = decodeLod(read('world/lod.bin'));
  const farTile = lod.tiles.find((t) => t.tx === 2 && t.tz === 0)!;
  fitKnownBuildings(farTile.buildings);
  expect(farTile.buildings.find((b) => b.id === 1132256433)).toMatchObject({ h: 3.4, roof: 'flat' });

  const other = decodeTile(read('world/t_11_5.bin')).buildings.find((b) => b.id === 989558653)!;
  const height = other.h;
  fitKnownBuildings([other]);
  expect(other.h).toBe(height);
});

it('střecha domu U Bulhara nikde v půdorysu neprotne podhled magistrály', () => {
  const tile = decodeTile(read('world/t_2_0.bin'));
  fitKnownBuildings(tile.buildings);
  const house = tile.buildings.find((b) => b.id === 1132256433)!;
  const bridges = new Bridges(worldNear(world, areaOf(house.p)), terrain);
  const height = (x: number, z: number) => terrain.heightAt(x, z);
  const top = highFoot(house.p, height) + house.h;

  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < house.p.length; i += 2) {
    minX = Math.min(minX, house.p[i]); maxX = Math.max(maxX, house.p[i]);
    minZ = Math.min(minZ, house.p[i + 1]); maxZ = Math.max(maxZ, house.p[i + 1]);
  }

  let samples = 0;
  for (let x = minX; x <= maxX; x += 0.5) for (let z = minZ; z <= maxZ; z += 0.5) {
    if (!pointInRing(x, z, house.p)) continue;
    const deck = bridges.deckAt(x, z);
    expect(deck, `mostovka ${x.toFixed(1)} ${z.toFixed(1)}`).not.toBeNull();
    samples++;
    expect(top, `podhled ${x.toFixed(1)} ${z.toFixed(1)}`).toBeLessThan(deck! - DECK_SLAB);
  }
  expect(samples).toBeGreaterThan(100);
});
