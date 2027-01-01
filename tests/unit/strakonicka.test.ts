import { stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';
import { lowerProfile, lowerWays, upperWays } from '../../src/world/strakonicka';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { DrawnSurface } from '../../src/roads/drawnSurface';
import { layoutLamps } from '../../src/city/lampLayout';
import { Polyline } from '../../src/core/util';

const read = (file: string) => readFileSync('public/data/' + file);
const data = readRoads();
it('Strakonická: souvislá jízda po obou pásech a pod nimi', () => {
  let triangles = 0;
  const world = decodeBase(read('world/base.bin')),
    grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const partial = { ...world, bridges: world.bridges.filter((r) => r.id !== 1327951157) };
  expect(new Bridges(partial, terrain).deckAt(-1047, 5023)).toBeNull();
  const bridges = new Bridges(world, terrain),
    collision = new Collision(terrain, bridges),
    roads = new RoadIndex(data);
  const drawn = new DrawnSurface();
  for (const [tx, tz] of [
    [-3, 10],
    [-3, 9],
    [-2, 10],
  ]) {
    const geo = roads.build(decodeTile(read(`world/t_${tx}_${tz}.bin`)), grid);
    if (tx === -3 && tz === 10) drawn.set('podjezd', geo.flatMap(part => part ? [part] : []));
    triangles += geo.reduce((n, g) => n + (g?.index.length ?? 0) / 3, 0);
    collision.setBanks(`${tx},${tz}`, banksOf(geo));
    collision.setRaisedRoads(`${tx},${tz}`, raisedOf(geo), {
      minX: tx * 500,
      minZ: tz * 500,
      maxX: (tx + 1) * 500,
      maxZ: (tz + 1) * 500,
    });
  }
  // Zdi obou lící jsou neprůchozí dole, nikoli ve výšce vozovky.
  for (const side of [-1, 1]) {
    const x = -1206.1 - 4.25 + (3.5 * side * 101.7) / 132.54;
    const z = 5312.2 + 5.085 + (3.5 * side * 85) / 132.54;
    expect.soft(collision.resolve(x, z, 0.3, terrain.drawnHeightAt(x, z)).hit).toBe(true);
    expect.soft(collision.resolve(x, z, 0.3, 24.2).hit).toBe(false);
  }
  expect.soft(collision.standAt(-1206.95, 5313.217)).toBeCloseTo(23.71, 1);
  const path = [4087940, 26226907, 172906876].flatMap((id, i) => {
    const tile = decodeTile(read('world/t_-3_' + (i === 2 ? 9 : 10) + '.bin'));
    return Array.from(tile.roads.find((r) => r.id === id)!.p).slice(i ? 2 : 0);
  });
  for (const dir of [-1, 1]) {
    let last = 0,
      slope = 0,
      jump = 0,
      northSlope = 0;
    for (let k = dir === 1 ? 0 : path.length - 2; k + 2 * dir >= 0 && k + 2 * dir < path.length; k += 2 * dir) {
      const dx = path[k + 2 * dir] - path[k],
        dz = path[k + 2 * dir + 1] - path[k + 1];
      const len = Math.hypot(dx, dz),
        n = Math.ceil(len * 10);
      for (let j = 0; j <= n; j++) {
        const x = path[k] + (j * dx) / n,
          z = path[k + 1] + (j * dz) / n;
        const h = collision.groundAt(x, z, last ? last + 0.3 : Infinity).y;
        const dy = Math.abs(h - last);
        if (j) {
          slope = Math.max(slope, (dy * n) / len);
          if (Math.min(k, k + 2 * dir) === path.length - 4) northSlope = Math.max(northSlope, (dy * n) / len);
        }
        if (last) jump = Math.max(jump, dy);
        last = h;
      }
    }
    console.log('rampa', { dir, slope, jump, northSlope });
    expect.soft(northSlope).toBeGreaterThan(0);
    expect.soft(northSlope).toBeLessThanOrEqual(0.05);
    expect.soft(jump).toBeLessThan(0.05);
    expect.soft(slope).toBeLessThanOrEqual(0.08);
  }
  const north = decodeTile(read('world/t_-3_9.bin'));
  const patch = stefanikTerrainJoin(grid, grid, 'strakonicka'); // Původní tři dlaždice na ad9e25ccd. I celá náhrada terénu se vejde do rozpočtu.
  expect(triangles + patch.index!.count / 3 - (11926 + 11000 + 8640)).toBeLessThanOrEqual(3000);
  const tile = decodeTile(read('world/t_-3_10.bin'));
  for (const id of [466417360, 866324379]) {
    const p = tile.roads.find(r => r.id === id)!.p;
    const x = p[p.length - 2], z = p[p.length - 1];
    for (let dx = -0.5; dx <= 0.5; dx += 0.05) for (let dz = -3; dz <= 3; dz += 0.1) {
      const base = lowerProfile(x + dx, z + dz).y - 0.25;
      expect(drawn.at(x + dx, z + dz, base) - base, `${id} ${dx} ${dz}`).toBeGreaterThan(0.15);
    }
  }
  const guards = bridges.deckGuards.filter(s => !s.noGrip && s.ax > -1070 && s.ax < -1010 && s.az > 5005 && s.az < 5040);
  expect(guards).toHaveLength(3);
  for (const g of guards) {
    const x = (g.ax + g.bx) / 2, z = (g.az + g.bz) / 2, y = g.base;
    expect(bridges.deckAt(x, z)).not.toBeNull();
    expect(collision.resolve(x, z, 0.35, y, 1.8).hit).toBe(true);
    expect(collision.vehicleSegmentsNear(x, z, 1, y, 1.5)).toContainEqual(g);
    expect(collision.vehicleSegmentsNear(x, z, 1, y - 5, 1.5)).not.toContainEqual(g);
  }
  const upper = tile.roads.filter(r => upperWays.has(r.id)).map(r => ({ axis: new Polyline(Array.from(r.p)), half: r.w / 2 }));
  const lamps = layoutLamps(tile.roads, [], { deck: (x, z) => bridges.deckAt(x, z) !== null });
  for (const l of lamps) {
    if (!l.bridge || l.z <= 5010 || l.z >= 5040 || l.x <= -1059 || l.x >= -1024) continue;
    expect(upper.every(r => r.axis.project(l.x, l.z).d >= r.half), `${l.x},${l.z}`).toBe(true);
  }
  for (const ids of [
    [466417360, 866324379, 866324392],
    [4048657, 1327951157, 11096206],
    [4048657, 1327951157, 1104786363],
    [354680575, 308288697, 308288698],
  ]) {
    // Začít před rampou. Dotaz bez nápovědy přímo pod ní by vybral horní patro.
    let y = 0,
      max = 0,
      slope = 0,
      gap = Infinity,
      ramp = Infinity,
      minDeck = Infinity,
      maxDeck = -Infinity;
    for (const id of ids) {
      const here = tile.roads.find((r) => r.id === id)!.p;
      const prev = north.roads.find((r) => r.id === id)?.p;
      const p = prev ? (id === 4048657 ? [...prev.slice(0, -2), ...here] : [...here.slice(0, -2), ...prev]) : here;
      for (let k = 2; k < p.length; k += 2) {
        const dx = p[k] - p[k - 2],
          dz = p[k + 1] - p[k - 1],
          len = Math.hypot(dx, dz),
          n = Math.ceil(len * 10);
        for (let j = 0; j <= n; j++) {
          const x = p[k - 2] + (dx * j) / n,
            z = p[k - 1] + (dz * j) / n;
          if (z > 5075 || z < 4983) continue;
          const g = collision.groundAt(x, z, y ? y + 0.3 : -Infinity),
            h = g.y;
          if (y && Math.abs(h - y) > max) {
            max = Math.abs(h - y);
          }
          if (j && y && (Math.abs(h - y) * n) / len > slope) {
            slope = (Math.abs(h - y) * n) / len;
          }
          if (id === 1327951157 || id === 308288697) {
            minDeck = Math.min(minDeck, h);
            maxDeck = Math.max(maxDeck, h);
          }
          y = h;
          const soffit = collision.soffitAt(x, z, h);
          if (soffit !== undefined) {
            if (id === 866324379) gap = Math.min(gap, soffit - h);
            if (id === 466417360) ramp = Math.min(ramp, soffit - h);
          }
        }
      }
    }
    expect.soft(max, ids.join()).toBeLessThanOrEqual(0.05);
    expect.soft(slope, ids.join()).toBeLessThanOrEqual(0.08);
    if (ids[0] === 466417360) {
      // Pod oběma konstrukcemi musí projet i vysoká vozidla.
      expect(Number.isFinite(ramp) && Number.isFinite(gap)).toBe(true);
      expect(gap).toBeGreaterThanOrEqual(4.2);
      expect(ramp).toBeGreaterThanOrEqual(4.2);
    } else {
      expect(minDeck).toBeGreaterThanOrEqual(14.2);
      expect(maxDeck).toBeLessThanOrEqual(14.4);
    }
    console.log(ids, { slope, max, gap, ramp, minDeck, maxDeck, triangles });
  }
}, 30000);

it('pěší a kola mají objížďku v obou směrech mimo automobilové pásy', () => {
  const graph = new RoadGraph(data);
  for (let e = 0; e < data.edges.a.length; e++) {
    const id = data.ways.id[data.edges.way[e]];
    if (upperWays.has(id) || lowerWays.has(id))
      expect(data.edges.flags[e] & (EDGE.FOOT | EDGE.BIKE_F | EDGE.BIKE_B)).toBe(0);
  }
  for (const mode of ['foot', 'bike'] as const)
    for (const dir of [-1, 1]) {
      const route = graph.routeXZ(-1040, 5020 - dir * 180, -1040, 5020 + dir * 180, mode, 160);
      expect(route?.points.length ?? 0).toBeGreaterThan(2);
    }
});
