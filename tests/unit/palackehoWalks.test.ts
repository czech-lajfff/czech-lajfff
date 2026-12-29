import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Player } from '../../src/player/Player';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { PALACKEHO_FRAME as frame } from '../../src/world/palackehoLayout';
import { palackehoPedestrianPaths } from '../../src/world/palackehoWalks';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

it('oba chodníky projdou předmostím bez výškového skoku a trasy chodců zůstanou na mostě', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')),
    grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain),
    collision = new Collision(terrain, bridges),
    data = readRoads();
  const tile = decodeTile(read('world/t_-2_3.bin')),
    geo = new RoadIndex(data).build(tile, grid);
  collision.setBanks('-2,3', banksOf(geo));
  collision.setRaisedRoads('-2,3', raisedOf(geo), { minX: -1000, minZ: 1500, maxX: -500, maxZ: 2000 });

  const graph = new RoadGraph(data),
    signals = prepareSignals(data);
  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(data));
  crossings.ensureTile('-2,3');
  const { ctx, peds, inner } = pedRig(-540, 1613);
  Object.assign(ctx, { collision, terrain });
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  const roads = new Map(palackehoPedestrianPaths('-2,3', tile.roads).map((r) => [r.id, r]));
  const player = new Player(
    {
      axis: (_: string, key: string) => Number(key === 'KeyW'),
      isDown: () => false,
      pressed: () => false,
      takeEdges: () => [],
    } as never,
    collision,
  );
  const wayOf = (e: number) => data.ways.id[graph.wayOf(e)];

  try {
    for (const [bridgeId, linkId, shoreId, side] of [
      [397818112, 996102488, 133330965, -1],
      [397819197, 996102487, 152460914, 1],
    ]) {
      const bridge = roads.get(bridgeId)!,
        link = roads.get(linkId)!;
      const start = frame.at(12, side * 6.1),
        end = frame.at(-7.55, side * 12.3);
      const onBridge = graph.nearest(start.x, start.z, 'foot', 5, (e) => wayOf(e) === bridgeId);
      const onShore = graph.nearest(end.x, end.z, 'foot', 5, (e) => wayOf(e) === shoreId);
      expect(onBridge, String(bridgeId)).not.toBeNull();
      expect(onShore, String(shoreId)).not.toBeNull();

      // Běžecká trasa používá stejné body grafu jako pěší. Hráč po nich jde skutečným ovládáním.
      for (const [from, to] of [
        [onBridge!, onShore!],
        [onShore!, onBridge!],
      ]) {
        const route = graph.route(from, to, 'foot', 2000, (e) => [bridgeId, linkId, shoreId].includes(wayOf(e)));
        expect(
          route?.steps.some((step) => wayOf(step.edge) === linkId),
          String(linkId),
        ).toBe(true);
        const line = new Polyline(route!.points);
        const [x0, z0] = line.sample(0);
        let y = collision.feetAt(x0, z0);
        for (let s = 0.1; s <= line.length + 0.1; s += 0.1) {
          const [x, z] = line.sample(Math.min(s, line.length)),
            next = collision.feetAt(x, z, y);
          expect.soft(Math.abs(next - y), `${bridgeId} ${x.toFixed(2)},${z.toFixed(2)}`).toBeLessThan(0.35);
          y = next;
        }
        player.spawn(x0, z0);
        for (let i = 0; i < 900; i++) {
          const { s } = line.project(player.pos.x, player.pos.z);
          if (s >= line.length - 0.25) break;
          const [x, z] = line.sample(s + 0.5),
            prev = player.pos.y;
          player.update(1 / 60, Math.atan2(x - player.pos.x, z - player.pos.z));
          expect.soft(Math.abs(player.pos.y - prev)).toBeLessThan(0.35);
        }
        const { s, d } = line.project(player.pos.x, player.pos.z);
        expect.soft(s).toBeGreaterThanOrEqual(line.length - 0.25);
        expect.soft(d).toBeLessThan(0.35);
      }

      peds.addChunk('-2,3', [bridge, link], []);
      for (const road of [bridge, link]) {
        const source = peds['sources'].query(road.p[0], road.p[1], 1).find((q) => q.road === road)!;
        const paths = peds['build'](source);
        expect(paths, String(road.id)).toHaveLength(1);
        for (const path of paths) {
          let y: number | undefined;
          for (let s = 0; s <= path.len + 0.1; s += 0.1) {
            const { x, z } = peds['sample'](path, Math.min(s, path.len));
            const next = peds['groundY'](path, x, z);
            if (y !== undefined) expect.soft(Math.abs(next - y), String(road.id)).toBeLessThan(0.35);
            y = next;
          }
        }
      }
    }

    // Pěší trasa na náplavce pod východním předmostím dostává spodní patro.
    const under = roads.get(1133112136)!;
    for (const offset of [-2, 0, 2]) {
      const { x, z } = frame.at(0.5, offset);
      const lower = collision.groundAt(x, z, terrain.heightAt(x, z) + 0.3);
      expect(lower.y).toBeLessThan((bridges.deckAt(x, z) ?? -Infinity) - 3);
    }
    expect(under).toBe(tile.roads.find((r) => r.id === under.id));
  } finally {
    player.avatar.dispose();
  }
}, 30000);
