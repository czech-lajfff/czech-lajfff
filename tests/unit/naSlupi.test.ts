import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import { preparedTest } from '../lib/preparedTest';
import { areaOf, worldNear } from '../lib/worldNear';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Player } from '../../src/player/Player';
import { RoadIndex } from '../../src/roads/workerRoads';
import { trainTrack } from '../../src/transit/railPaths';
import { mergeTransitData } from '../../src/transit/transitData';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { footingOf } from '../../src/world/footing';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);

preparedTest('Na Slupi: obousměrný průchod pod třemi kolejemi a spojitý násep', 10, function* () {
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  yield;
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  yield;
  const tile = decodeTile(read('world/t_0_4.bin'));
  const transit = mergeTransitData(JSON.parse(read('transit.json').toString()), JSON.parse(read('transit-osm.json').toString()));
  const pathIds = [31527176, 1512143743] as const;
  const railTriples = [[503195795, 503195794, 34067448], [4890576, 503195796, 115925361], [158905802, 503195797, 282400811]] as const;
  const sampled: number[] = [];
  for (const id of pathIds) sampled.push(...tile.roads.find((r) => r.id === id)!.p);
  for (const ids of railTriples) for (const id of ids) sampled.push(...tile.rails.find((r) => r.id === id)!.p);
  const railRoutes = transit.routes.filter((route) => route.mode === 'rail').flatMap((route) => route.variants.flatMap((variant) => {
    const track = new Polyline(trainTrack(route, variant).p);
    const center = track.project(28.1, 2324.65);
    if (center.d > 7) return [];
    for (let s = Math.floor((center.s - 60) / 6) * 6; s < center.s + 60; s += 6) {
      sampled.push(...track.sample(s).slice(0, 2));
      for (let k = 1; k <= 24; k++) sampled.push(...track.sample(s - 6 + k / 4).slice(0, 2));
    }
    return [{ short: route.short, track, centerS: center.s }];
  }));
  yield;
  const bridges = new Bridges(worldNear(base, areaOf(sampled)), terrain), collision = new Collision(terrain, bridges);
  yield;
  const roads = new RoadIndex(readRoads('public/data/roads.bin')).build(tile, grid);
  collision.addTile('0,4', [], tile.roads);
  collision.setFooting('0,4', footingOf(roads));
  collision.setRaisedRoads('0,4', raisedOf(roads), { minX: 0, minZ: 2000, maxX: 500, maxZ: 2500 });
  collision.setBanks('0,4', banksOf(roads));
  yield;
  for (const id of pathIds) {
    const { p } = tile.roads.find((r) => r.id === id)!;
    const points = Array.from({ length: p.length / 2 }, (_, k) => [p[k * 2], p[k * 2 + 1]]);
    for (const path of [points, [...points].reverse()]) {
      const track = new Polyline(path.flat());
      const player = new Player({
        axis: (_: string, key: string) => Number(key === 'KeyW'), isDown: () => false, pressed: () => false, takeEdges: () => [],
      } as never, collision);
      try {
        player.spawn(...track.sample(0));
        let below = 0;
        for (let k = 0; k < track.length * 18; k++) {
          const { x, y, z } = player.pos;
          const s = track.project(x, z).s;
          if (s >= track.length - 0.2) break;
          const ceiling = bridges.railSoffitAt(x, z);
          if (ceiling !== undefined) {
            expect(ceiling - y, String(id)).toBeGreaterThan(2.4);
            below++;
          }
          const [tx, tz] = track.sample(s + 0.5);
          player.update(0.05, Math.atan2(tx - x, tz - z));
        }
        expect(track.project(player.pos.x, player.pos.z).s, String(id)).toBeGreaterThanOrEqual(track.length - 0.2);
        expect(below).toBeGreaterThan(50);
      } finally {
        player.avatar.dispose();
      }
    }
    yield;
  }

  // Ze skutečných sousedních úseků tratě, od terénu po terén v obou směrech.
  for (const ids of railTriples) {
    const parts = ids.map((id) => Array.from(tile.rails.find((r) => r.id === id)!.p));
    const track = new Polyline(parts.flat());
    const middle = track.project(parts[1][0], parts[1][1]).s;
    for (const dir of [-1, 1]) {
      let y = Infinity;
      for (let d = -55; d <= 55; d += 0.25) {
        const [x, z] = track.sample(Math.max(0, Math.min(track.length, middle + dir * d)));
        const point = collision.groundAt(x, z, y + 2);
        if (Number.isFinite(y)) expect(Math.abs(point.y - y), String(ids[1])).toBeLessThan(0.12);
        if (Math.abs(d) < 6) expect(point.bridge).toBe(true);
        y = point.y;
      }
    }
    yield;
  }

  // Skutečné trasy vlaků. Kolejnice se vzorkují po 6 m, vůz průběžně.
  const axes = base.bridgeRails.filter((r) => [503195794, 503195796, 503195797].includes(r.id))
    .map((r) => new Polyline(Array.from(r.p)));
  const seen = new Set<string>();
  for (const { short, track, centerS } of railRoutes) {
    seen.add(short);
    let rail = Infinity, car = Infinity;
    for (let s = Math.floor((centerS - 60) / 6) * 6; s < centerS + 60; s += 6) {
      const [x, z] = track.sample(s);
      const previous = rail;
      rail = collision.groundAt(x, z, rail + 2).y;
      for (let k = 1; k <= 24; k++) {
        const t = s - 6 + k / 4;
        const [px, pz] = track.sample(t);
        car = collision.groundAt(px, pz, car + 3).y;
        if (Math.abs(t - centerS) > 5.5) continue;
        expect(Math.min(...axes.map((axis) => axis.project(px, pz).d))).toBeLessThanOrEqual(0.5);
        expect(car).toBeCloseTo(bridges.deckAt(px, pz)!, 4);
        expect(Math.abs(car - (previous + (rail - previous) * k / 24))).toBeLessThan(0.12);
      }
    }
  }
  expect([...seen]).toEqual(expect.arrayContaining(['R16', 'R26', 'S7']));
});
