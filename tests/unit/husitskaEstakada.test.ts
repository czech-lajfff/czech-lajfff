import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { footingOf } from '../../src/world/footing';
import { raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

// Estakáda zvedla výhybku nad Husitskou vysoko nad zem: dřívější výřez terénu pod kolejemi už není potřeba.
const read = (file: string) => readFileSync('public/data/' + file);

it('Husitská: koleje vedou vysoko nad terénem a zem pod mostem je souvislá a schůdná', () => {
  const world = decodeBase(read('world/base.bin')), tile = decodeTile(read('world/t_2_0.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const road = new RoadIndex(readRoads()).build(tile, grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const bridges = new Bridges(world, terrain), collision = new Collision(terrain, bridges, []);
  collision.addTile('2,0', [], tile.roads);
  collision.setRaisedRoads('2,0', raisedOf(road), { minX: 1000, minZ: 0, maxX: 1500, maxZ: 500 });
  collision.setFooting('2,0', footingOf(road));
  terrain.follow({ x: 1341.3, y: 25, z: 77.6 } as Parameters<Terrain['follow']>[0]);

  for (const id of [910376813, 910376814]) {
    const line = new Polyline(Array.from(world.bridgeRails.find((rail) => rail.id === id)!.p));
    for (let s = 0.05; s < line.length; s += 0.1) {
      const [ax, az, heading] = line.sample(s);
      for (const offset of [-0.7575, 0, 0.7575]) {
        const x = ax + offset * Math.cos(heading), z = az - offset * Math.sin(heading);
        const deck = bridges.deckAt(x, z, undefined, id);
        expect(deck, `${id} ${s.toFixed(1)}`).not.toBeNull();
        expect(deck! - terrain.drawnHeightAt(x, z), `${id} ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(2);
      }
    }
  }

  // Bývalý výřez a jeho okolí: žádná díra ani schod, chůze zůstává na zemi.
  for (let x = 1290; x <= 1320; x += 0.5) for (let z = 60; z <= 80; z += 0.5) {
    // Kreslená i chozená zem: žádná díra ani schod na půlmetrovém kroku.
    for (const height of [(px: number, pz: number) => terrain.heightAt(px, pz), (px: number, pz: number) => terrain.drawnHeightAt(px, pz)]) {
      const y = height(x, z);
      for (const [nx, nz] of [[x + 0.5, z], [x, z + 0.5]]) expect(Math.abs(height(nx, nz) - y), `${x}, ${z}`).toBeLessThan(0.45);
    }
  }

  let samples = 0;
  for (const path of tile.roads.filter((r) => [159059969, 445727759, 172856024, 172856029].includes(r.id))) {
    const line = new Polyline(Array.from(path.p));
    let last: number | null = null;
    for (let s = 0; s <= line.length; s += 0.25) {
      const [x, z] = line.sample(s);
      if (x < 1270 || x > 1360 || z < 40 || z > 110) { last = null; continue; }
      const y = collision.feetAt(x, z, collision.streetAt(x, z).y);
      expect(y - terrain.heightAt(x, z), `${path.id} ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.4);
      if (last !== null) expect(Math.abs(y - last), `${path.id} ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.3);
      last = y;
      samples++;
    }
  }
  expect(samples).toBeGreaterThan(100);
}, 30_000);
