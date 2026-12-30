// Chodci jdou k přechodu a po něm bez kolizí, takže zeď nebo zábradlí v cestě musí vyřadit už příprava sítě (linkCrossings).
import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { GameTime } from '../../src/core/GameTime';
import { CrossingIndex, type Crossing } from '../../src/roads/crossings';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { prepareTraffic } from '../../src/roads/roadsPrep';
import { crossingStops } from '../../src/roads/signals';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { pedRig, quietRoads } from './support/pedRig';

type Walker = Record<string, unknown> & { xing: { pts: number[] } | null };
type Path = { pts: ArrayLike<number>; len: number; xs: { c: Crossing; k: 0 | 1; s: number }[] };
type Net = {
  build(src: unknown): Path[]; sources: { query(x: number, z: number, r: number): { paths?: Path[] }[] };
  sample(p: Path, s: number): { x: number; z: number };
  startCrossing(p: Walker, xl: Path['xs'][number]): boolean; roads: unknown;
  stepCrossing(p: Walker, dt: number, vehicle: null, service: null): void; mayEnter(): boolean;
};
/** Chodec na trase u přechodu spustí přechod jako ve hře; vrací jeho lomenou čáru, nebo null, když nejde. */
function cross(net: Net, path: Path, xl: Path['xs'][number]): number[] | null {
  return start(net, path, xl)?.xing!.pts ?? null;
}
function start(net: Net, path: Path, xl: Path['xs'][number]): Walker | null {
  const at = net.sample(path, xl.s);
  const ped: Walker = { path, s: xl.s, dir: 1, x: at.x, y: 0, z: at.z, speed: 1.3, xing: null, group: null, seed: 1, missionHold: false };
  return net.startCrossing(ped, xl) ? ped : null;
}

it('Masarykovo nábřeží: přechod u Mánesa končí na chodníku před zábradlím a za zábradlí chodec trasu nedostane', () => {
  const read = (f: string) => readFileSync('public/data/' + f);
  const base = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  cutQuays(quays, terrain, bridges);
  const col = new Collision(terrain, bridges);
  const world = { onTileLoaded: [] as ((t: unknown) => void)[], onTileUnloaded: [] };
  const emb = new Embankments(world as never, new Scene(), col, { addFixed() {}, removeChunk() {} } as never, new GameTime(), quays);
  const g = new RoadGraph(readRoads('public/data/roads.bin')), prep = prepareTraffic(g.d);
  const crossings = new CrossingIndex(g, prep.carDegree, crossingStops(prep), prep.crossingTiles);

  const { ctx, peds, inner } = pedRig(-505, 1157);
  Object.assign(ctx, { terrain, collision: col });
  peds.setRoads(quietRoads(g, crossings, () => 0));
  for (const key of ['-2,2', '-1,2']) {
    const [tx, tz] = key.split(',').map(Number), data = decodeTile(read(`world/t_${tx}_${tz}.bin`));
    for (const fn of world.onTileLoaded) fn({ key, data });
    crossings.ensureTile(key);
    peds.addChunk(key, data.roads, data.areas);
  }
  while (emb.refresh()) { /* přestavba */ }
  const net = inner as unknown as Net;
  const build = () => net.sources.query(-505, 1157, 150).flatMap((src) => (src.paths = net.build(src)));
  let paths = build();
  const tries = (c: Crossing) => paths.flatMap((p) => p.xs.filter((l) => l.c === c).map((l) => ({ k: l.k, walk: cross(net, p, l) })));

  const near = crossings.near(-505, 1157, 120, []);
  const railed = near.find((c) => c.node === 70001)!;
  const a = crossings.end(railed, 0, { x: 0, z: 0 }), b = crossings.end(railed, 1, { x: 0, z: 0 });
  // zábradlí stojí na hraně nábřeží za západním koncem přechodu; konce spojuje volný chodník a vozovka
  const free = (ax: number, az: number, bx: number, bz: number) =>
    col.rayDistance(ax, az, bx, bz, col.groundAt(ax, az, 15).y + 0.6) >= Math.hypot(bx - ax, bz - az) - 0.01;
  expect(free(a.x, a.z, b.x, b.z)).toBe(true);
  expect(free(a.x, a.z, a.x - 4, a.z)).toBe(false);
  const walks = tries(railed).filter((t) => t.walk);
  expect(new Set(walks.map((t) => t.k)).size).toBe(2);
  for (const { walk } of walks) for (let i = 0; i + 3 < walk!.length; i += 2)
    expect(free(walk![i], walk![i + 1], walk![i + 2], walk![i + 3])).toBe(true);

  // kdyby přechod končil za zábradlím, chodec ho nedostane
  const end = crossings.end.bind(crossings);
  crossings.end = (c, k, out) => { const p = end(c, k, out); if (c === railed && k === 0) p.x -= 4; return p; };
  paths = build();
  const blocked = tries(railed);
  expect(blocked.length).toBeGreaterThan(0);
  expect(blocked.filter((t) => t.walk)).toHaveLength(0);
  crossings.end = end;
  paths = build();

  // běžný přechod vedle: chodí se po něm dál oběma směry
  expect(near.some((c) => c !== railed && new Set(tries(c).filter((t) => t.walk).map((t) => t.k)).size === 2)).toBe(true);
}, 60_000);

/**
 * Dvě pěší cesty, A podél z = 0 a B podél z = 10, a přechod s konci (10, 8) u B a (10, 2) u A. Trasy vznikají dřív, než
 * je přechod zveřejněn (přechod ze sousední dlaždice); `wall` říká, kde v tu chvíli stojí zeď na přímce z = 1.
 */
function twoWalks() {
  const { ctx, peds, inner } = pedRig(10, 0);
  const wall = { half: 0, near: 0 };
  Object.assign(ctx.collision, {
    rayDistance: (ax: number, az: number, bx: number, bz: number) => {
      const d = Math.hypot(bx - ax, bz - az);
      // zeď na z = 1 (u chodníku A) a na z = 9 (u chodníku B), každá v pásu kolem x = 10
      for (const [z, half] of [[1, wall.half], [9, wall.near]]) {
        // koncové body se počítají, stejně jako u skutečného paprsku
        if (az === bz || (az - z) * (bz - z) > 0) continue;
        const t = (z - az) / (bz - az);
        if (Math.abs(ax + (bx - ax) * t - 10) < half) return d * t;
      }
      return d;
    },
  });
  const net = inner as unknown as Net;
  peds.addChunk('0,0', [0, 10].map((z, i) => ({ id: i + 1, t: 'footway' as const, p: [0, z, 20, z], w: 3, level: 0 })) as never, []);
  const paths = net.sources.query(10, 5, 30).flatMap((src) => net.build(src));
  const a = paths.find((p) => p.pts[1] === 0)!, b = paths.find((p) => p.pts[1] === 10)!;
  const c = { id: 7, node: 7, ctrl: -1, peds: [], holdUntil: 0, waiting: 0 } as unknown as Crossing;
  net.roads = {
    crossings: { end: (_c: Crossing, k: 0 | 1, out: { x: number; z: number }) => Object.assign(out, { x: 10, z: k ? 2 : 8 }) },
    graph: { edgesNear: () => [] }, signalTime: () => 0,
  };
  return { net, wall, a, b, walk: () => cross(net, b, { c, k: 0, s: 10 }), walker: () => start(net, b, { c, k: 0, s: 10 })! };
}

it('bez zdi se přechod jde rovně na nejbližší bod druhého chodníku', () => {
  const { a, walk } = twoWalks();
  expect(a).toBeDefined();
  expect(walk()!.slice(-2)[1]).toBe(0);
});

it('zeď postavená po trasách: trasa starší než přechod se před chůzí ověří také', () => {
  const { wall, walk } = twoWalks();
  expect(walk()).not.toBeNull();
  wall.half = 20;
  expect(walk()).toBeNull();
});

it('zakrytý jen nejbližší bod chodníku: přechod skončí na volném bodě vedle a žádný úsek nejde zdí', () => {
  const { wall, walk } = twoWalks();
  wall.half = 0.3;
  const pts = walk()!;
  expect(pts).not.toBeNull();
  expect(Math.abs(pts[pts.length - 2] - 10)).toBeGreaterThan(0.6);
});

it('vykročení před dojitím na čekací místo neuřízne roh zdi', () => {
  const { net, wall, walker } = twoWalks();
  wall.near = 0.6;
  net.mayEnter = () => true;
  const ped = walker() as Walker & { x: number; z: number; xing: { pts: number[]; walking: boolean } };
  // čeká se stranou od zdi, chodec ale stojí ještě před ní
  expect(Math.abs(ped.xing.pts[0] - 10)).toBeGreaterThan(1.2);
  for (let i = 0; i < 100 && !ped.xing.walking; i++) net.stepCrossing(ped, 0.1, null, null);
  expect(ped.xing.walking).toBe(true);
  const [ax, az, bx, bz] = ped.xing.pts;
  const t = (9 - az) / (bz - az);
  expect(Math.abs(ax + (bx - ax) * t - 10)).toBeGreaterThanOrEqual(0.6);
});
