import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { layoutLamps } from '../../src/city/lampLayout';
import { Polyline } from '../../src/core/util';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Player } from '../../src/player/Player';
import { CrossingIndex, crossingTiles } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareSignals } from '../../src/roads/signals';
import { KIND } from '../../src/roads/roadGeometry';
import { laneOffset, lanesPerDirection } from '../../src/roads/trafficLogic';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

function loadVltavska() {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const collision = new Collision(terrain, new Bridges(base, terrain));
  const data = readRoads(), graph = new RoadGraph(data), signals = prepareSignals(data);
  const tile = decodeTile(read('world/t_2_-3.bin')), geo = new RoadIndex(data).build(tile, grid);
  collision.setBanks('2,-3', banksOf(geo));
  collision.setRaisedRoads('2,-3', raisedOf(geo), { minX: 1000, minZ: -1500, maxX: 1500, maxZ: -1000 });

  const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(data));
  crossings.ensureTile('2,-3');
  const crossing = crossings.near(1114.5, -1155.3, 1)[0];
  return { terrain, collision, graph, data, tile, geo, crossings, crossing };
}

const { terrain, collision, graph, data, tile, geo, crossings, crossing } = loadVltavska();

it('vede hráče i chodce z Hlávkova mostu po horní pěšině na Vltavskou', () => {
  const walk = tile.roads.find(r => r.id === 628811876)!;
  const landing = tile.roads.find(r => r.id === 628811879)!;
  const points = Array.from({ length: walk.p.length / 2 }, (_, i) => [walk.p[i * 2], walk.p[i * 2 + 1]]);
  for (let i = landing.p.length - 4; i >= 0; i -= 2) points.push([landing.p[i], landing.p[i + 1]]);
  const player = new Player({
    axis: (_: string, key: string) => Number(key === 'KeyW'),
    isDown: () => false, pressed: () => false, takeEdges: () => [],
  } as never, collision);
  try {
    for (const route of [points, points.slice().reverse()]) {
      const line = new Polyline(route.flat());
      player.spawn(...line.sample(0));
      let progress = 0, jump = 0, floor = player.pos.y;
      for (let frame = 0; frame < 2400 && progress < line.length - 0.25; frame++) {
        const [x, z] = line.sample(progress + 0.5), prev = player.pos.y;
        player.update(1 / 60, Math.atan2(x - player.pos.x, z - player.pos.z));
        jump = Math.max(jump, Math.abs(player.pos.y - prev));
        floor = Math.min(floor, player.pos.y);
        progress = line.project(player.pos.x, player.pos.z).s;
      }
      expect(progress).toBeGreaterThan(line.length - 0.3);
      expect(jump).toBeLessThan(0.35);
      expect(floor).toBeGreaterThan(4.7);
    }
  } finally { player.avatar.dispose(); }

  const { ctx, peds, inner } = pedRig(1114, -1152);
  Object.assign(ctx, { collision, terrain });
  peds.setRoads(quietRoads(graph, crossings, () => inner.now));
  peds.addChunk('2,-3', [walk, landing], []);
  const [approach, exit] = [walk, landing].map(road => {
    const source = peds['sources'].query(1114, -1152, 60).find(src => src.road === road)!;
    const paths = peds['build'](source);
    expect(paths).toHaveLength(1);
    const path = paths[0];
    let prev = peds['groundY'](path, path.pts[0], path.pts[1]), jump = 0, floor = prev;
    for (let s = 0.1; s <= path.len + 0.1; s += 0.1) {
      const { x, z } = peds['sample'](path, Math.min(s, path.len));
      const y = peds['groundY'](path, x, z);
      jump = Math.max(jump, Math.abs(y - prev));
      floor = Math.min(floor, y);
      prev = y;
    }
    expect(jump).toBeLessThan(0.35);
    expect(floor).toBeGreaterThan(4.7);
    return path;
  });
  expect(approach.len).toBeGreaterThan(33);
  expect(exit.len).toBeGreaterThan(8);
  expect(collision.groundAt(1117.14057, -1119.72603, 0.5).y).toBeCloseTo(0.476, 2);
}, 30_000);

it('přechod přes nájezd je průchozí z obou stran', () => {
  const a = crossings.end(crossing, 0), b = crossings.end(crossing, 1);
  for (const [start, end] of [[a, b], [b, a]]) {
    let y = collision.feetAt(start.x, start.z);
    for (let i = 1; i <= 100; i++) {
      const x = start.x + (end.x - start.x) * i / 100, z = start.z + (end.z - start.z) * i / 100;
      const next = collision.feetAt(x, z, y);
      expect(Math.abs(next - y)).toBeLessThan(0.35);
      expect(collision.resolve(x, z, 0.3, next, 1.8).hit).toBe(false);
      y = next;
    }
  }
});

it('žádnému jízdnímu pruhu do 60 m od přechodu nestojí v cestě zeď ani terén nad 20 cm', () => {
  // Zachytit i svislé stěny z workeru, které se nedostanou do kolizí.
  // Vzorkujeme celé hrany trojúhelníků, protože jejich vrcholy mohou ležet mimo pruh.
  const walls: { x: number; z: number; y: number }[] = [];
  for (const g of geo) if (g) {
    const { position: p, index, road } = g;
    for (let i = 0; i < index.length; i += 3) {
      const first = 4 * index[i], code = road[first + 3];
      if ((code >> 8) !== KIND.curb || !(code & 8) || road[first] >= -0.5) continue;
      for (let k = 0; k < 3; k++) {
        const a = 3 * index[i + k], b = 3 * index[i + (k + 1) % 3];
        const steps = Math.max(1, Math.ceil(Math.hypot(p[a] - p[b], p[a + 2] - p[b + 2]) * 4));
        for (let j = 0; j <= steps; j++) {
          const at = (axis: number) => p[a + axis] + (p[b + axis] - p[a + axis]) * j / steps;
          const x = at(0), z = at(2);
          if (Math.hypot(x - crossing.x, z - crossing.z) <= 62) walls.push({ x, z, y: at(1) });
        }
      }
    }
  }
  const seen = new Set<number>();
  const obstacles = new Map<number, number>();
  for (const edge of graph.edgesNear(crossing.x, crossing.z, 65)) {
    const flags = data.edges.flags[edge], way = data.edges.way[edge], id = data.ways.id[way];
    const lanes = data.ways.lanes[way], one = !(flags & EDGE.CAR_F && flags & EDGE.CAR_B);
    graph.forEachSeg(edge, (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (!len) return;
      for (const dir of [1, -1]) {
        if (!(flags & (dir === 1 ? EDGE.CAR_F : EDGE.CAR_B))) continue;
        for (let lane = 0; lane < lanesPerDirection(lanes, one); lane++) {
          const offset = dir * laneOffset(data.ways.w[way], lanes, one, lane);
          for (let j = 0; j <= Math.ceil(len * 4); j++) {
            const t = j / Math.ceil(len * 4);
            const x = ax + t * (bx - ax) - (bz - az) * offset / len;
            const z = az + t * (bz - az) + (bx - ax) * offset / len;
            if (Math.hypot(x - crossing.x, z - crossing.z) > 60) continue;
            seen.add(id);
            const y = (flags & EDGE.BRIDGE ? collision.bridges.deckAt(x, z) : terrain.streetTop(id, x, z)) ?? terrain.heightAt(x, z);
            let rise = terrain.drawnHeightAt(x, z) - y;
            for (const wall of walls) if (Math.hypot(wall.x - x, wall.z - z) < 1) rise = Math.max(rise, wall.y - y);
            if (rise > 0.2) obstacles.set(id, Math.max(obstacles.get(id) ?? 0, rise));
          }
        }
      }
    });
  }
  expect(seen.size).toBeGreaterThan(20);
  expect(seen.has(26965561)).toBe(true);
  expect([...obstacles]).toEqual([]);
}, 30_000);

it('sjezd 40706224 je souvislý pro pěší i kola auta po 20 cm v obou směrech', () => {
  const way = tile.roads.find(r => r.id === 40706224)!;
  const line = new Polyline(Array.from(way.p));
  for (const dir of [-1, 1]) for (const hint of [0, 0.3]) for (const off of [-3, -1.5, -1.46, 0, 1.5, 3]) {
    let y: number | undefined;
    for (let i = 0; i <= Math.ceil(line.length / 0.2); i++) {
      const [x, z, heading] = line.sample(dir > 0 ? i * 0.2 : line.length - i * 0.2);
      const px = x - off * Math.cos(heading), pz = z + off * Math.sin(heading);
      const g = collision.groundAt(px, pz, y === undefined ? Infinity : y + hint);
      if (g.water || (y !== undefined && Math.abs(g.y - y) > 0.25))
        throw Error(`směr ${dir}, nápověda ${hint}, stopa ${off}, bod ${px}, ${pz}: ${y} → ${g.y}`);
      y = g.y;
    }
  }
});

it.each([[233309744, 1, 0], [233309744, -1, 0], [144074224, 1, 0], [144074224, -1, 0], [233309743, 1, 0], [233309743, -1, 0], [233309743, -1, 1.5]])('cesta %i u sjezdu je průchozí bez skoků ve směru %i od %f m', (id, dir, start) => {
  const stairs = tile.roads.find(r => r.id === id)!;
  const line = new Polyline(Array.from(stairs.p));
  const player = new Player({
    axis: (_: string, key: string) => Number(key === 'KeyW'),
    isDown: () => false, pressed: () => false, takeEdges: () => [],
  } as never, collision);
  try {
    let s = dir < 0 ? line.length - start : start;
    const end = dir < 0 ? 0 : line.length;
    const [x, z, heading] = line.sample(s);
    player.spawn(x, z, heading + (dir < 0 ? Math.PI : 0), collision.streetAt(x, z).y);
    for (let frame = 0; frame < 200 && (end - s) * dir > 0.1; frame++) {
      const [tx, tz] = line.sample(s + dir * Math.min(0.5, Math.abs(end - s)));
      const prev = player.pos.y;
      player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      if (Math.abs(player.pos.y - prev) > 0.3)
        throw Error(`směr ${dir}, pozice ${player.pos.toArray()}, před krokem ${prev}`);
      s = line.project(player.pos.x, player.pos.z).s;
    }
    expect(Math.abs(end - s), `směr ${dir}, pozice ${player.pos.toArray()}`).toBeLessThan(0.1);
  } finally { player.avatar.dispose(); }
});

it('u schodů 144074224 má sjezd lampy na obou krajích mimo jízdní pás', () => {
  const ramp = tile.roads.find(r => r.id === 40706224)!;
  const line = new Polyline(Array.from(ramp.p));
  const stairs = new Polyline(Array.from(tile.roads.find(r => r.id === 144074224)!.p));
  const lamps = layoutLamps(tile.roads, tile.areas, {
    deck: (x, z) => collision.bridges.deckAt(x, z) !== null,
  }).filter(l => l.bridge && line.project(l.x, l.z).s > line.length / 2 && line.project(l.x, l.z).d < 4);
  expect(lamps).toHaveLength(2);
  const sides = new Set<number>();
  for (const l of lamps) {
    const { s, d } = line.project(l.x, l.z);
    const [x, z, heading] = line.sample(s);
    sides.add(Math.sign((l.x - x) * Math.cos(heading) - (l.z - z) * Math.sin(heading)));
    expect(d).toBeGreaterThan(ramp.w / 2 - 0.2);
    expect(d).toBeLessThanOrEqual(ramp.w / 2);
    expect(Math.abs(collision.groundAt(l.x, l.z).y - collision.groundAt(x, z).y)).toBeLessThan(0.2);
    expect(stairs.project(l.x, l.z).d).toBeGreaterThan(1.25);
  }
  expect(sides.size).toBe(2);
  expect(Math.hypot(lamps[0].x - lamps[1].x, lamps[0].z - lamps[1].z)).toBeGreaterThanOrEqual(10);
});
