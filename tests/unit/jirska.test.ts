import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { packWalkableRoofFaces } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { blockSolid, castleTriangles } from '../../src/world/castle/castleMesh';
import { FRAME } from '../../src/world/castle/castlePlan';
import { gardenWall, JIRSKA_YEW, JIRSKA_YEW_ROOM } from '../../src/world/castle/jirska';
import { pointInRing } from '../../src/core/util';

it('mříže hledí do Jiřské a zmizí s blízkým modelem', () => {
  const bars = (far: boolean) => castleTriangles(28649, far, [])!.filter(t => t.color === '#282727');
  expect(bars(true)).toHaveLength(0);
  expect(bars(false)).toHaveLength(396);
  for (const t of bars(false)) expect(t.n[2]).toBeLessThan(-.75);
});

it('kamenná zeď uzavírá mezeru mezi rohy domů a nechává Jiřskou volnou', () => {
  const tile = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  const rec = tile.buildings.find(b => b.id === 28649)!;
  const terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
  const heightAt = (x: number, z: number) => sampleHeight(terrain, x, z);
  const collision = new Collision({ bbox: { minX: -3000, minZ: -3000, maxX: 3000, maxZ: 3000 }, heightAt,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  const info = { rec, base: 48, top: 78.5 };
  collision.addTile('hrad', [info as never], [], packWalkableRoofFaces([info]));
  const { p, top } = blockSolid(gardenWall[0]);
  const hit = (x: number, z: number) => collision.resolve(x,z,.35,heightAt(x,z)).hit;
  for (let i=0; i<=20; i++) {
    const x = p[0]+(p[2]-p[0])*i/20, z = p[1]+(p[3]-p[1])*i/20;
    expect(top-heightAt(x,z)).toBeGreaterThan(1.4);
    expect(hit(x+.1,z+.12)).toBe(true);
    expect(hit(x+1.25,z+1.55)).toBe(false);
  }
  collision.removeTile('hrad');
  expect(hit(-1277.4,-443.65)).toBe(false);
});

it('tis za kamennou zdí nepřerůstá zahradní líc ani nestojí v budově', () => {
  const c = Math.cos(FRAME.a), s = Math.sin(FRAME.a);
  const dx = JIRSKA_YEW[0] - FRAME.x, dz = JIRSKA_YEW[1] - FRAME.z;
  const u = dx * c + dz * s, v = dz * c - dx * s;
  const wall = gardenWall[1]; // koruna (širší než tělo zdi: d = 0,64)
  const ux = Math.cos(wall.a), vz = Math.sin(wall.a);
  // Kolmá vzdálenost středu tisu od osy zdi směrem do zahrady (normála [sin a, -cos a])
  const north = (u - wall.c[0]) * vz - (v - wall.c[1]) * ux;
  const gardenGap = north - wall.d / 2;
  const maxCrownRadius = JIRSKA_YEW_ROOM - 0.15;
  expect(gardenGap).toBeGreaterThanOrEqual(maxCrownRadius);
  const tile = decodeTile(readFileSync('public/data/world/t_-3_-1.bin'));
  for (const b of tile.buildings) expect(pointInRing(JIRSKA_YEW[0], JIRSKA_YEW[1], b.p), `budova ${b.id}`).toBe(false);
});
