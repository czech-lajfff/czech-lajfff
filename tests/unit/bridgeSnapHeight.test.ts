// Přichycení s výškou vlastní mostovky musí zůstat na téže sjízdné cestě jako bez výšky.
import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { prepareRoads } from '../../src/roads/roadsPrep';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Bridges } from '../../src/world/Bridges';
import { levelStreetGround } from '../../src/world/streetLevels';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { levelsFile } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);
const world = decodeBase(read('world/base.bin'));
const grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, world);
levelStreetGround(grid);
const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const bridges = new Bridges(world, terrain);
const levels = levelsFile('public/data/roads.bin');
const roadsBuf = read('roads.bin');
const prep = prepareRoads({ buf: roadsBuf.buffer.slice(roadsBuf.byteOffset, roadsBuf.byteOffset + roadsBuf.byteLength), levels: existsSync(levels) ? JSON.parse(readFileSync(levels, 'utf8')) : undefined });
const graph = new RoadGraph(prep.d);
const d = prep.d;

it('s výškou vlastní mostovky se sjízdný most přichytí na stejnou cestu jako bez výšky', () => {
  let checked = 0, low = 0;
  for (let e = 0; e < d.edges.len.length; e++) {
    if (!(d.edges.flags[e] & EDGE.BRIDGE) || !(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
    const at = { x: 0, z: 0, h: 0 };
    graph.pointAt(e, d.edges.len[e] / 2, at);
    const deck = bridges.deckAt(at.x, at.z);
    if (deck === null) continue;
    const plain = graph.nearest(at.x, at.z, 'car', 20);
    if (!plain) continue;
    const lifted = graph.nearest(at.x, at.z, 'car', 20, undefined, undefined, deck);
    expect(lifted, `${d.ways.id[d.edges.way[e]]} ${at.x.toFixed(1)},${at.z.toFixed(1)}`).toBeTruthy();
    expect(d.ways.id[d.edges.way[lifted!.edge]], `${d.ways.id[d.edges.way[e]]} y=${deck.toFixed(2)}`).toBe(d.ways.id[d.edges.way[plain.edge]]);
    checked++;
    if (deck < 9.2) low++;
  }
  expect(checked).toBeGreaterThan(50);
  expect(low).toBeGreaterThan(20);
});
