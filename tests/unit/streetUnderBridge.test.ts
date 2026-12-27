import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { eligible, nearestHydrant } from '../../src/missions/incidentSites';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const flat = (deck: number | null) => new Collision(
  { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 10, water: { pool: () => 0, levelAt: () => 0 } } as never,
  { walls: [], deckAt: () => deck } as never);

it('nábřeží těsně nad terénem je ulice, vysoký most nad hlavou ne', () => {
  expect(flat(null).streetAt(0, 0).y).toBe(10);
  expect(flat(10.7).streetAt(0, 0).y).toBe(10.7);
  expect(flat(52).groundAt(0, 0).y).toBe(52);
  expect(flat(52).streetAt(0, 0)).toMatchObject({ y: 10, bridge: false });
});

describe('událost v Oldřichově ulici pod Nuselským mostem stojí na ulici, ne na mostovce', () => {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const collision = new Collision(terrain, new Bridges(base, terrain)), graph = new RoadGraph(readRoads());
  it('projde všechny úseky Oldřichovy pod mostem', () => {
    let under = 0;
    for (let e = 0; e < graph.d.edges.len.length; e++) {
      if (graph.nameOf(e) !== 'Oldřichova') continue;
      for (let s = 0; s <= graph.d.edges.len[e]; s += 2) {
        const { x, z } = graph.pointAt(e, s), ground = terrain.heightAt(x, z);
        if (collision.groundAt(x, z).y < ground + 30) continue;
        under++;
        expect(collision.streetAt(x, z).y).toBeCloseTo(ground, 1);
      }
    }
    expect(under).toBeGreaterThan(3);
  });
  it.each([[-273.4, -519.5], [-1477.4, 1598.4]])('hydrant %s, %s stojí u země', (x, z) => {
    const h = nearestHydrant(graph, { x, z }, 18)!;
    expect(Math.hypot(h.x - x, h.z - z)).toBeLessThan(1);
    expect(collision.streetAt(h.x, h.z).y).toBeCloseTo(terrain.heightAt(h.x, h.z), 1);
  });
});

it('na rampě u Čechova mostu, která vede na mostovku bez příznaku mostu, se událost nelosuje', () => {
  const graph = new RoadGraph(readRoads());
  const ramp = [...graph.d.edges.len.keys()].filter(e => graph.d.ways.id[graph.d.edges.way[e]] === 998180850);
  expect(ramp.length).toBeGreaterThan(0);
  expect(ramp.some(e => eligible(graph, e))).toBe(false);
});
