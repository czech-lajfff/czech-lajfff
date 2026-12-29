// Trojský most: jižní konec OSM 173751818 navazuje na ulici Pod Lisem bez schodu (#1757).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { canalOf, exactCanal, raiseBanks } from '../../src/world/canal';
import { Collision } from '../../src/world/Collision';
import { cutQuays } from '../../src/world/embankment';
import { waterLevelOf } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { Terrain } from '../../src/world/Terrain';
import { sinkWeirHumps, weirWalls } from '../../src/world/weirWalls';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const base = decodeBase(read('world/base.bin'));
const terrainData = decodeTerrain(read('terrain.bin'));
const canal = canalOf(base.water);
if (canal) raiseBanks(terrainData, canal, base.water);
const levels = new Map(base.water.map((area) => [area, waterLevelOf(area, terrainData, false)]));
const river = new RiverMask(base.water, readRiver(), base.bbox, base.water.filter((area) => levels.get(area) === 0));
if (canal) exactCanal(canal, river);
sinkWeirHumps(terrainData, river, weirWalls(base.water, river));
const quays = fitStartTerrain(terrainData, base);
const terrain = new Terrain(terrainData, base.bbox, river, 1);
if (canal) terrain.setCanal(canal);
const bridges = new Bridges(base, terrain);
cutQuays(quays, terrain, bridges);
const collision = new Collision(terrain, bridges, []);

const tile = decodeTile(read('world/t_2_-6.bin'));
const road = tile.roads.find((r: { id: number }) => r.id === 173751819);
const cycle = tile.roads.find((r: { id: number }) => r.id === 262281984);

function maxStep(p: ArrayLike<number>, step = 1): number {
  let prev: number | null = null, worst = 0;
  const sample = (x: number, z: number) => {
    const y = collision.groundAt(x, z).y;
    if (prev !== null) worst = Math.max(worst, Math.abs(y - prev));
    prev = y;
  };
  sample(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) sample(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
  }
  return worst;
}

describe('Trojský most, jižní konec', () => {
  it('z mostovky sjede na ulici Pod Lisem bez schodu přes 0,65 m', () => {
    expect(road, 'v dlaždici 2,-6 chybí OSM 173751819').toBeTruthy();
    expect(maxStep(road!.p)).toBeLessThanOrEqual(0.65);
  });

  it('cyklostezka z jižního konce sjede na břeh bez schodu přes 0,65 m', () => {
    expect(cycle, 'v dlaždici 2,-6 chybí OSM 262281984').toBeTruthy();
    expect(maxStep(cycle!.p)).toBeLessThanOrEqual(0.65);
  });

  it('uprostřed drží desku nad hladinou zdrže Troja', () => {
    const deck = bridges.deckAt(1060, -2780);
    expect(deck).not.toBeNull();
    expect(deck!).toBeGreaterThan(terrain.waterLevelAt(1060, -2780) + 6.5);
  });
});
