import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Raycaster, Vector3 } from 'three';
import { layoutLamps } from '../../src/city/lampLayout';
import { Polyline } from '../../src/core/util';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { unpackIprFile } from '../../src/data/iprPack.mjs';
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
import { prepareHlavkuvSurvey, type HlavkuvSurvey } from '../../src/world/hlavkuvProfile';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walker } from '../lib/bridgeWalk';
import { pedRig, quietRoads } from './support/pedRig';

// Silnice a geometrie dlaždice na zaměření IPR nezávisejí, druhé načtení je proto nestaví znovu.
function loadRoads(grid: ReturnType<typeof decodeTerrain>) {
  const data = readRoads();
  const tile = decodeTile(readFileSync('public/data/world/t_2_-3.bin'));
  return { data, tile, geo: new RoadIndex(data).build(tile, grid) };
}

function loadVltavska(survey: HlavkuvSurvey | null = null, roads?: ReturnType<typeof loadRoads>) {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const collision = new Collision(terrain, new Bridges(base, terrain, survey));
  const { data, tile, geo } = roads ?? loadRoads(grid);
  collision.setBanks('2,-3', banksOf(geo));
  collision.setRaisedRoads('2,-3', raisedOf(geo), { minX: 1000, minZ: -1500, maxX: 1500, maxZ: -1000 });
  return { terrain, collision, data, tile, geo };
}

const { terrain, collision, data, tile, geo } = loadVltavska();
const graph = new RoadGraph(data), signals = prepareSignals(data);
const crossings = new CrossingIndex(graph, signals.carDegree, signals.stops, crossingTiles(data));
crossings.ensureTile('2,-3');
const crossing = crossings.near(1114.5, -1155.3, 1)[0];

// Zaměřená varianta se staví jednou mimo časovou mez testu, stejně jako náhradní nahoře.
const measured = (() => {
  const part = (tz: number) => {
    const bytes = readFileSync(`public/data/ipr-3d/t_2_${tz}.bin`);
    return decodeIprTile(unpackIprFile(new Uint8Array(bytes).buffer), 2, tz);
  };
  const south = part(-2), north = part(-3);
  const survey = prepareHlavkuvSurvey(south.get(21)!, [...south.get(22)!, ...north.get(22)!]);
  return { survey, collision: loadVltavska(survey, { data, tile, geo }).collision };
})();

it.each([
  ['s náhradou', collision],
  ['s IPR', measured.collision],
] as const)('pěšina 33773002 projde pod severním koncem v obou směrech %s', (_, support) => {
  expect(measured.survey).not.toBeNull();
  const path = new Polyline(Array.from(tile.roads.find(r => r.id === 33773002)!.p));
  for (const dir of [-1, 1]) {
    const player = walker(support);
    const from = dir === 1 ? 17 : 57, to = dir === 1 ? 57 : 17;
    const [x, z, h] = path.sample(from);
    player.spawn(x, z, h, support.streetAt(x, z).y);
    const [endX, endZ] = path.sample(to);
    for (let step = 0; step < 440 && Math.hypot(player.pos.x - endX, player.pos.z - endZ) > 0.18; step++) {
      const along = path.project(player.pos.x, player.pos.z).s;
      const [tx, tz] = path.sample(along + dir * 0.5);
      player.update(0.05, Math.atan2(tx - player.pos.x, tz - player.pos.z));
      expect(player.swimming).toBe(false);
      expect(player.pos.y).toBeLessThan(2);
    }
    expect(Math.hypot(player.pos.x - endX, player.pos.z - endZ)).toBeLessThan(0.25);
  }
});

it('okraj nájezdu 28159873 nevyčnívá nad sestup pěšiny 628811876 k přechodu', () => {
  const way = tile.roads.find(r => r.id === 628811876)!;
  const line = new Polyline(Array.from(way.p));
  for (const dir of [-1, 1]) {
    let y = Infinity;
    for (let i = 0; i <= 30; i++) {
      const [x, z] = line.sample(line.length - (dir > 0 ? 31 - i : i + 1) / 10);
      const next = collision.groundAt(x, z, y).y;
      if (i) expect(Math.abs(next - y)).toBeLessThan(0.1);
      y = next;
    }
  }
});

it('na spoji u pěšiny zůstává podepřená celá vozovka nájezdu 28159873', () => {
  const way = tile.roads.find(r => r.id === 28159873)!;
  const line = new Polyline(Array.from(way.p));
  for (const s of [0.1, 1.39, 1.4, 1.41, 2, 3]) {
    const [x, z, h] = line.sample(s);
    const y = collision.bridges.roadwayAt(x, z, 0)!;
    expect(y).toBeGreaterThan(5);
    for (const side of [-1, 1]) {
      const road = (d: number) => collision.bridges.roadwayAt(x + side * d * Math.cos(h), z - side * d * Math.sin(h), 0);
      expect(road(way.w / 2 - 0.01)).toBeCloseTo(y, 3);
      expect(road(way.w / 2 + 0.01)).toBeUndefined();
    }
    for (let off = -way.w / 2; off <= way.w / 2; off += 0.25) {
      // V překryvu se sousední horní deskou ověř přímo oporu nájezdu.
      const floor = collision.bridges.deckAt(x + off * Math.cos(h), z - off * Math.sin(h), undefined, way.id);
      expect(floor, `s=${s}, off=${off}`).toBeCloseTo(y, 2);
    }
  }
});

it('široký díl nájezdu 28159873 začíná ve švu opory a přesahuje jen na konci', () => {
  const { p, id } = tile.roads.find(r => r.id === 28159873)!;
  const length = Math.hypot(p[2] - p[0], p[3] - p[1]);
  const ux = (p[2] - p[0]) / length, uz = (p[3] - p[1]) / length;
  const at = (s: number) => collision.bridges.deckAt(p[0] + ux * s - uz * 5.4, p[1] + uz * s + ux * 5.4, undefined, id);
  expect(at(1.39)).toBeNull();
  expect(at(1.41)).not.toBeNull();
  // Na vnější hraně mimo užší díl zkontroluj skutečné vrcholy v dávce.
  const pos = collision.bridges['batch'].mesh.geometry.getAttribute('position');
  const stations: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) - p[0], z = pos.getZ(i) - p[1];
    if (Math.abs(x * uz - z * ux + 5.5) > 0.001) continue;
    const s = x * ux + z * uz;
    if (s > 0 && s < length + 0.5) stations.push(s);
  }
  expect(Math.min(...stations)).toBeCloseTo(1.4, 3);
  expect(Math.max(...stations)).toBeCloseTo(length + 0.3, 3);
});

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

it.each([
  ['s náhradou', collision],
  ['s IPR', measured.collision],
] as const)('u přechodu pod nájezdem není vedle pěšiny neviditelná deska %s', (_, support) => {
  // Půlkruh širšího dílu nájezdu 28159873 držel u (1113,75; −1152,6) desku 0,6 m nad zemí.
  expect(Math.abs(support.groundAt(1113.75, -1152.6, 7.3).y - support.groundAt(1113.25, -1152.6, 7.3).y)).toBeLessThan(0.25);
  const landing = new Polyline(Array.from(tile.roads.find(r => r.id === 628811879)!.p));
  // Osa a 0,6 m od ní na straně vozovky, od přechodu ke konci horní pěšiny a zpět.
  for (const off of [0, 0.6]) for (const dir of [1, -1]) {
    let y = Infinity, jump = 0;
    for (let i = 0; i <= 40; i++) {
      const [x, z, h] = landing.sample(landing.length - (dir > 0 ? 4 - i / 10 : i / 10));
      const next = support.groundAt(x + off * Math.cos(h), z - off * Math.sin(h), y).y;
      if (i) jump = Math.max(jump, Math.abs(next - y));
      y = next;
    }
    expect(jump, `off=${off}, dir=${dir}`).toBeLessThan(0.25);
  }
});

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

it('dojezd 40706224 na 628818164 nemá přes šířku vozovky výškový schod', () => {
  const approach = tile.roads.find(r => r.id === 40706224)!;
  const street = tile.roads.find(r => r.id === 628818164)!;
  const line = new Polyline([...approach.p, ...street.p.slice(2)]);
  const join = new Polyline(Array.from(approach.p)).length;
  for (const dir of [-1, 1]) for (const off of [0, -1.75, 1.75, 3]) {
    let y: number | undefined, max = 0;
    for (let i = 0; i <= 160; i++) {
      const [x, z, heading] = line.sample(join + dir * (i * 0.1 - 8));
      const next = collision.groundAt(x - off * Math.cos(heading), z + off * Math.sin(heading),
        y === undefined ? Infinity : y + 0.3).y;
      if (y !== undefined) max = Math.max(max, Math.abs(next - y));
      y = next;
    }
    expect(max, `směr ${dir}, stopa ${off} m`).toBeLessThanOrEqual(0.10);
  }
});

it('poslední pole 40706224 má kolizi pod nakresleným asfaltem nejvýš o 5 cm', () => {
  const way = tile.roads.find(r => r.id === 40706224)!;
  const line = new Polyline(Array.from(way.p));
  const last = way.p.length - 4;
  const length = Math.hypot(way.p[last + 2] - way.p[last], way.p[last + 3] - way.p[last + 1]);
  const down = new Vector3(0, -1, 0);
  const ray = new Raycaster();
  collision.bridges.group.updateMatrixWorld(true);
  for (const distance of [0.2, 1, 4, 8, length - 0.05]) for (const off of [0, -1.75, 1.75, -3, 3]) {
    const [x, z, h] = line.sample(line.length - distance);
    const px = x - off * Math.cos(h), pz = z + off * Math.sin(h);
    const y = collision.bridges.roadwayAt(px, pz, 0);
    expect(y).toBeDefined();
    ray.set(new Vector3(px, y! + 0.15, pz), down);
    const hit = ray.intersectObject(collision.bridges.group, true)[0];
    expect(hit, `před koncem ${distance} m, stopa ${off} m`).toBeDefined();
    expect(Math.abs(hit.point.y - y!), `před koncem ${distance} m, stopa ${off} m, asfalt ${hit.point.y}, opora ${y}`).toBeLessThanOrEqual(0.05);
  }
  for (const off of [0, -1.75, 1.75, -3, 3]) {
    const sample = (s: number) => {
      const [x, z, h] = line.sample(s);
      return collision.groundAt(x - off * Math.cos(h), z + off * Math.sin(h)).y;
    };
    const station = line.length - length;
    expect(Math.abs(sample(station - 0.05) - sample(station + 0.05)),
      `horní šev, stopa ${off} m`).toBeLessThanOrEqual(0.05);
  }
  for (const fraction of [0.25, 0.5, 0.75]) {
    const [x, z, h] = line.sample(line.length - length * (1 - fraction));
    const off = way.w / 2 - 0.25, px = x - off * Math.cos(h), pz = z + off * Math.sin(h);
    const y = collision.bridges.roadwayAt(px, pz, 0)!;
    ray.set(new Vector3(px, 10, pz), down);
    const hit = ray.intersectObject(collision.bridges.group, true)[0];
    expect(Math.abs(hit.point.y - y - 1.04), `výška parapetu v ${fraction} pole`).toBeLessThanOrEqual(0.05);
  }
  const [x, z, h] = line.sample(line.length - 0.2);
  const nx = Math.cos(h), nz = -Math.sin(h), edge = way.w / 2;
  const y = collision.bridges.roadwayAt(x - nx * (edge - .01), z - nz * (edge - .01), 0)!;
  ray.set(new Vector3(x - nx * (edge + .08), y - .06, z - nz * (edge + .08)), new Vector3(nx, 0, nz));
  const side = ray.intersectObject(collision.bridges.group, true)[0];
  expect(side?.distance).toBeCloseTo(.08, 2);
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

it('ramena 142816864 a 144074230 mají shodnou šířku 3 m, přesné rohy bez přesahu a souvislé stopy po celé šířce', () => {
  const segs = (collision.bridges as unknown as { segsAt: (x: number, z: number) => Array<{ id: number; ax: number; az: number; bx: number; bz: number; ha: number; hb: number; hw: number }> })
    .segsAt(1176.8, -1149.0).filter(s => s.id === 142816864 || s.id === 144074230);
  const uniq = [...new Map(segs.map(s => [`${s.id}:${s.ax.toFixed(1)}:${s.bx.toFixed(1)}`, s])).values()];
  const ramp142 = uniq.find(s => s.id === 142816864)!;
  const out = uniq.find(s => s.id === 144074230 && s.bx > 1190)!;
  const ret = uniq.find(s => s.id === 144074230 && s.bx < 1175)!;
  const pos = (collision.bridges as unknown as { batch: { mesh: { geometry: { getAttribute: (n: string) => { count: number; getX: (i: number) => number; getY: (i: number) => number; getZ: (i: number) => number } } } } }).batch.mesh.geometry.getAttribute('position');

  // Skutečné vrcholy desek (bez svislých bočních zábradlí) musí sedět na hw = 1,50 m bez přesahu ±0,3 m
  // a všechny čtyři rohy každé desky (5 mm dovnitř) musí mít odpovídající deckAt.
  for (const s of [ramp142, out, ret]) {
    expect(s.hw).toBeCloseTo(1.5, 4);
    const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
    const found = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i) - s.ax, pz = pos.getZ(i) - s.az;
      const al = px * ux + pz * uz, ac = px * uz - pz * ux;
      if (al < -0.05 || al > len + 0.05 || Math.abs(Math.abs(ac) - s.hw) > 0.01) continue;
      const sy = s.ha + (s.hb - s.ha) * Math.max(0, Math.min(1, al / len));
      if (Math.abs(pos.getY(i) - sy) > 0.01) continue;
      // U spoje 142816864→144074230 (lom 1,64°) leží sousední roh 4,3 cm za koncem ve stejné výšce.
      if (s === ret) expect(al).toBeLessThanOrEqual(len + 0.005);
      if (Math.abs(al) < 0.005 || Math.abs(al - len) < 0.005) {
        found.add(`${al > len / 2 ? 1 : 0}:${ac > 0 ? 1 : 0}`);
      }
    }
    expect(found.size).toBe(4);
    for (const al of [0.005, len - 0.005]) for (const ac of [-s.hw + 0.005, s.hw - 0.005]) {
      const x = s.ax + ux * al + uz * ac, z = s.az + uz * al - ux * ac;
      const expected = s.ha + (s.hb - s.ha) * (al / len);
      const own = collision.bridges.deckAt(x, z, undefined, s.id);
      const got = collision.bridges.deckAt(x, z);
      expect(own, `${s.id} own al=${al.toFixed(3)} ac=${ac.toFixed(3)}`).not.toBeNull();
      expect(own!).toBeGreaterThanOrEqual(expected - 0.001);
      expect(own! - expected, `${s.id} own al=${al.toFixed(3)} ac=${ac.toFixed(3)}`).toBeLessThan(0.2);
      expect(got, `${s.id} al=${al.toFixed(3)} ac=${ac.toFixed(3)}`).not.toBeNull();
      expect(got!).toBeGreaterThanOrEqual(expected - 0.001);
      // Na straně přilehlé k sousednímu ramenu (ac < 0) žádný přesah horního patra; na vnějším konci smí být sjezd 40706224.
      if (ac < 0) expect(got! - expected, `${s.id} al=${al.toFixed(3)} ac=${ac.toFixed(3)}`).toBeLessThan(0.2);
    }
  }

  // Tři původně sporné rohy i místo bývalého skoku ve stopě +1,54 m už neleží na horní desce.
  for (const [x, z] of [[1173.3556, -1146.0292], [1177.1024, -1147.4572], [1177.6339, -1147.6601],
    [1176.1525, -1147.1127], [1176.1059, -1147.0946]]) {
    expect(collision.bridges.deckAt(x, z)).toBeNull();
    expect(collision.groundAt(x, z).y).toBeLessThan(1.3);
  }

  // Střed vnějšího klínu mezi čely 142816864→144074230 (lom 1,64°) musí mít desku i oporu po celé šířce.
  const da = Math.hypot(ramp142.bx - ramp142.ax, ramp142.bz - ramp142.az);
  const db = Math.hypot(out.bx - out.ax, out.bz - out.az);
  const uax = (ramp142.bx - ramp142.ax) / da, uaz = (ramp142.bz - ramp142.az) / da;
  const ubx = (out.bx - out.ax) / db, ubz = (out.bz - out.az) / db;
  for (let d = 0.05; d <= 1.495; d += 0.05) {
    const ax = ramp142.bx - uaz * d, az = ramp142.bz + uax * d;
    const bx = out.ax - ubz * d, bz = out.az + ubx * d;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    expect(collision.bridges.deckAt(mx, mz), `klín d=${d.toFixed(2)}`).toBeCloseTo(ramp142.hb, 3);
    expect(collision.groundAt(mx, mz, ramp142.hb).y, `klín ground d=${d.toFixed(2)}`).toBeCloseTo(ramp142.hb, 3);
  }
  for (const [x, z] of [[1177.334254, -1147.603865], [1177.157377, -1148.066130]]) {
    expect(collision.bridges.deckAt(x, z)).toBeCloseTo(ramp142.hb, 3);
    expect(collision.groundAt(x, z, ramp142.hb).y).toBeCloseTo(ramp142.hb, 3);
  }

  // Vzdálenost mezi souběžnými 3 m deskami musí být kladná.
  const rlen = Math.hypot(ret.bx - ret.ax, ret.bz - ret.az), rux = (ret.bx - ret.ax) / rlen, ruz = (ret.bz - ret.az) / rlen;
  for (const s of [ramp142, out]) {
    const slen = Math.hypot(s.bx - s.ax, s.bz - s.az), sux = (s.bx - s.ax) / slen, suz = (s.bz - s.az) / slen;
    for (let al = 0; al <= rlen; al += 0.1) {
      const x = ret.ax + rux * al, z = ret.az + ruz * al;
      const sal = (x - s.ax) * sux + (z - s.az) * suz;
      if (sal < 0 || sal > slen) continue;
      expect(Math.abs((x - s.ax) * suz - (z - s.az) * sux) - 3).toBeGreaterThan(0.05);
    }
  }

  // Stopy po celé šířce oběma směry na obou cestách i přes společný uzel (1176,8; −1149,0).
  const w142 = tile.roads.find(r => r.id === 142816864)!;
  const w144 = tile.roads.find(r => r.id === 144074230)!;
  for (const [label, pts] of [
    ['144074230', Array.from(w144.p)],
    ['142816864', Array.from(w142.p)],
    ['spoj', [...Array.from(w142.p), ...Array.from(w144.p).slice(2)]],
  ] as const) {
    const line = new Polyline([...pts]);
    for (const off of [-1.495, -1.25, -1.0, 0, 1.0, 1.25, 1.495]) for (const dir of [1, -1]) {
      let prev = 0;
      const steps = Math.ceil(line.length * 20);
      for (let i = 0; i <= steps; i++) {
        const s = dir > 0 ? Math.min(line.length, i * 0.05) : Math.max(0, line.length - i * 0.05);
        const [cx, cz, h] = line.sample(s);
        const px = cx - off * Math.cos(h), pz = cz + off * Math.sin(h);
        const y = collision.groundAt(px, pz, i ? prev + 0.3 : Infinity).y;
        if (i) expect(Math.abs(y - prev), `${label} off=${off} dir=${dir} s=${s.toFixed(2)} (${px.toFixed(3)},${pz.toFixed(3)})`).toBeLessThanOrEqual(0.3);
        prev = y;
      }
    }
  }
});

it('nájezd 40706225 má spojitou korunu a kolizi po skutečných lících parapetu', () => {
  const way = tile.roads.find(r => r.id === 40706225)!;
  const line = new Polyline(Array.from(way.p));
  const bridge = collision.bridges;
  const walls = bridge.deckGuards.filter(g => g.id === way.id);
  const runs = walls.filter(g => Math.hypot(g.bx - g.ax, g.bz - g.az) > 0.8);
  expect(runs).toHaveLength(18);
  expect(walls).toHaveLength(22);

  bridge.group.updateMatrixWorld(true);
  const ray = new Raycaster();
  const down = new Vector3(0, -1, 0);
  const joinAt = (x: number, z: number) => runs.some(g => Math.hypot(x - g.ax, z - g.az) < 0.001);
  expect(runs.filter(g => joinAt(g.bx, g.bz))).toHaveLength(14);
  for (const face of runs) {
    // Mezi lícem a osou stěny musí být i v zatáčkách vrchní kámen.
    const dx = face.bx - face.ax, dz = face.bz - face.az;
    const length = Math.hypot(dx, dz);
    for (const t of [0.02, 0.5, 0.98]) {
      const x = face.ax + dx * t, z = face.az + dz * t;
      const base = face.base + (face.endBase! - face.base) * t;
      const top = face.top + (face.topB! - face.top) * t;
      expect(collision.resolve(x, z, 0.08, base + 0.1).hit).toBe(true);
      ray.far = 0.09;
      let topHit = false;
      for (const sign of [-1, 1]) {
        ray.set(new Vector3(x + sign * dz / length * 0.12, top + 0.045, z - sign * dx / length * 0.12), down);
        if (ray.intersectObject(bridge.group)[0]) topHit = true;
      }
      expect(topHit, `koruna u ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
    }
  }

  for (let distance = 0.1; distance < line.length - 0.1; distance += 0.2) {
    const [x, z] = line.sample(distance);
    const y = bridge.roadDeckAt(x, z, way.id);
    if (y !== null) expect(collision.resolve(x, z, 0.3, y).hit).toBe(false);
  }
  // Hrana uvnitř společné desky musí zůstat průchozí.
  expect(collision.resolve(1113.57, -1109.82, 0.3, 6.85).hit).toBe(false);
});

it('u STOP na konci nájezdu je za bývalým výběžkem průchozí opora', () => {
  const x = 1115.49, z = -1108.72;
  const dx = 0.54, dz = -0.84;
  const start = 7.35;
  for (const dir of [-1, 1]) {
    let y = start;
    for (let i = 0; i <= 16; i++) {
      const t = dir * (i - 8) * 0.06;
      const px = x + dx * t, pz = z + dz * t;
      const next = collision.groundAt(px, pz, y).y;
      expect(Math.abs(next - y)).toBeLessThan(0.22);
      expect(collision.resolve(px, pz, 0.3, next).hit).toBe(false);
      y = next;
    }
  }
  // Hrana o kus níž po nájezdu má nosnou část parapetu dál.
  const rail = collision.bridges.deckGuards.find(g => g.id === 40706225 && g.ax < 1111 && g.az > -1112 && g.bx > 1109)!;
  const mx = (rail.ax + rail.bx) / 2, mz = (rail.az + rail.bz) / 2;
  expect(collision.resolve(mx, mz, 0.15, (rail.base + rail.endBase!) / 2 + 0.1).hit).toBe(true);
});

it('u STOP a nad pruhy nájezdu 40706225 zůstává nakreslená opora', () => {
  const bridge = collision.bridges;
  bridge.group.updateMatrixWorld(true);
  const ray = new Raycaster(undefined, undefined, 0, 12);
  const down = new Vector3(0, -1, 0);
  const at = (x: number, z: number) => {
    ray.set(new Vector3(x, 12, z), down);
    return ray.intersectObject(bridge.group).find(hit => hit.face!.normal.y > 0.65);
  };
  // Stopy kol i osa u příčných pásů. Stejná výška fyzické opory,
  // horní obraz zůstává u terénu, kterým auto i hráč skutečně projíždí.
  for (const [x, z] of [[1111.78, -1114.25], [1111.73, -1113.86], [1110.17, -1113.91]]) {
    const y = collision.groundAt(x, z, 6.6).y;
    const hit = at(x, z);
    expect(hit).toBeDefined();
    expect(Math.abs(hit!.point.y - y)).toBeLessThan(0.10);
    const color = (hit!.object as import('three').Mesh).geometry.getAttribute('color');
    expect(color.getX(hit!.face!.a)).toBeCloseTo(0.065, 2);
  }
  // Klín je horní líc sousední desky; z vozovky se vykreslí asfalt v její výšce.
  for (const [x, z] of [[1117.35, -1113.66], [1117.2, -1113.45], [1117.45, -1114]]) {
    const hit = at(x, z);
    expect(hit).toBeDefined();
    const color = (hit!.object as import('three').Mesh).geometry.getAttribute('color');
    expect(color.getX(hit!.face!.a)).toBeCloseTo(0.065, 2);
    expect(Math.abs(hit!.point.y - collision.groundAt(x, z, 7.35).y)).toBeLessThan(0.04);
  }
  // Od STOP v místě, kde z koruny vystupovala hnědá bočnice sdílené desky.
  const eye = new Vector3(1114.2, 8.65, -1114.8);
  ray.set(eye, new Vector3(1116.20274, 7.29191, -1109.33092).sub(eye).normalize());
  const seam = ray.intersectObject(bridge.group).find(hit => hit.distance > 4);
  expect(seam?.face?.normal.y).toBeGreaterThan(0.65);
  for (const [x, z] of [[1116.045, -1109.06], [1116.13, -1108.99], [1116.23, -1109.22]]) {
    const hit = at(x, z);
    expect(hit).toBeDefined();
    expect(Math.abs(hit!.point.y - collision.groundAt(x, z, 7.35).y)).toBeLessThan(0.12);
  }
});
