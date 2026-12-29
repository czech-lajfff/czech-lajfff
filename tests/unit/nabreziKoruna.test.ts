import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it } from 'vitest';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { GameTime } from '../../src/core/GameTime';
import { decodeBase, decodeTerrain, decodeTile, tileKey, tileOf } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments, embankmentField } from '../../src/world/embankment';
import { footingOf } from '../../src/world/footing';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import type { WorldStream } from '../../src/world/WorldStream';
import { buildJanackovoStairs } from '../../src/world/janackovoStairs';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

it('lávka 485075832 se pojí přes kamenné schody na korunu Janáčkova nábřeží a neposune břeh ostrova', () => {
  const read = (f: string) => readFileSync('public/data/' + f);
  const base = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const river = new RiverMask(base.water, readRiver(), base.bbox);
  const terrain = new Terrain(grid, base.bbox, river, 1);
  const bridges = new Bridges(base, terrain);
  const collision = new Collision(terrain, bridges);
  cutQuays(quays, terrain, bridges);

  const world = { base, onTileLoaded: [] as ((t: { key: string; data?: ReturnType<typeof decodeTile> }) => void)[], onTileUnloaded: [] as ((t: { key: string }) => void)[] };
  const banks = new Embankments(world as unknown as WorldStream, new Scene(), collision, { addFixed() {}, removeChunk() {} } as unknown as StreetLamps, new GameTime(), quays);
  const ri = new RoadIndex(readRoads());
  const [cx, cz] = tileOf(-883, 1236);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const tx = cx + dx, tz = cz + dz, key = tileKey(tx, tz);
    let tile: ReturnType<typeof decodeTile>;
    try { tile = decodeTile(read(`world/t_${tx}_${tz}.bin`)); } catch { continue; }
    const geo = ri.build(tile, grid);
    collision.setRaisedRoads(key, raisedOf(geo), { minX: tx * 500, minZ: tz * 500, maxX: (tx + 1) * 500, maxZ: (tz + 1) * 500 });
    collision.setFooting(key, footingOf(geo));
    collision.setBanks(key, banksOf(geo));
    for (const cb of new Set(world.onTileLoaded)) cb({ key, data: tile });
  }
  while (banks.refresh()) { /* dopočítání sousedních ulic */ }

  // 1. Koruna nábřeží po trase 30028657 i 1390729473 zůstává souvislá.
  let prev = collision.groundAt(-882.7, 1241.5, 6.5).y;
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, x = -882.7 + (-884.1 + 882.7) * t, z = 1241.5 + (1234.0 - 1241.5) * t;
    const g = collision.groundAt(x, z, prev);
    expect(g.water, `voda na 30028657 v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
    expect(collision.crownAt?.(x, z, prev), `koruna na 30028657 v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBeGreaterThan(6);
    expect(Math.abs(g.y - prev), `schod v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBeLessThan(0.2);
    prev = g.y;
  }
  for (const [x, z] of [[-880.62, 1239.08], [-880.91, 1237.67], [-881.10, 1236.70], [-880.10, 1236.50]] as const) {
    const g = collision.groundAt(x, z, 6.5);
    expect(g.water).toBe(false);
    expect(collision.crownAt?.(x, z, 6.5)).toBeGreaterThan(6);
    expect(g.y).toBeGreaterThan(6);
    expect(bridges.deckAt(x, z)).toBeNull();
  }

  // 2. Plná obousměrná chůze nábřeží → horní podesta → 16 schodů → spodní podesta → lávka 485075832 → Dětský ostrov.
  const ox = -879.600, oz = 1236.867, ux = 0.26201, uz = 0.96507, vx = uz, vz = -ux;
  const pt = (u: number, v: number): [number, number] => [ox + ux * u + vx * v, oz + uz * u + vz * v];
  const waypoints: [number, number][] = [
    pt(8.83, -1.5),  // nábřeží před otvorem v zábradlí
    pt(8.83, 1.25),  // horní podesta
    pt(2.00, 1.25),  // pata 16 schodů
    pt(-0.31, 1.25), // spodní podesta v ose lávky 485075832
    pt(-0.31, 2.50), // nástup na lávku 485075832
    [-872.4, 1234.9], // konec lávky na Dětském ostrově
  ];
  const route = waypoints.slice(1).flatMap(([bx, bz], i) => {
    const [ax, az] = waypoints[i], steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.15);
    return Array.from({ length: steps }, (_, k) => [ax + (bx - ax) * (k + 1) / steps, az + (bz - az) * (k + 1) / steps] as const);
  });
  for (const dir of [route, [...route].reverse()]) {
    let y = collision.groundAt(dir[0][0], dir[0][1], 10).y;
    for (const [x, z] of dir) {
      const g = collision.groundAt(x, z, y);
      expect(g.water, `voda v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
      expect(Math.abs(g.y - y), `schod v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBeLessThan(0.25);
      expect(collision.resolve(x, z, 0.35, g.y).hit, `překážka v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(false);
      y = g.y;
    }
  }

  // 3. Strana Dětského ostrova nesmí mít posunutý břeh ani díru bez terénu, vody nebo desky.
  const field = embankmentField(quays.river!, quays.tiles, (x, z) => terrain.waterLevelNear(x, z, 16), bridges, quays.crown)!;
  const nodeVal = (x: number, z: number) => field.data[(Math.round((z - field.z0) / field.cell) * field.nx + Math.round((x - field.x0) / field.cell)) * 2];
  for (const [x, z, expected] of [
    [-880, 1220, -2.600], [-880, 1230, -1.713], [-880, 1250, 3.527],
    [-870, 1220, 3.160], [-870, 1230, 1.788], [-870, 1250, -1.207],
  ] as const) {
    expect(nodeVal(x, z), `quayField(${x},${z})`).toBeCloseTo(expected, 2);
  }
  // Uzel z=1240 se dělením úseku v otvoru zábradlí pohne jen o ~0,019 m (oproti chybě −2,700 m).
  expect(nodeVal(-880, 1240)).toBeCloseTo(0.888, 1);
  expect(nodeVal(-870, 1240)).toBeCloseTo(1.223, 1);
  for (let z = 1230; z <= 1240; z += 0.25) for (let x = -876; x <= -869; x += 0.25) {
    const hasTerrain = terrain.quayAt(x, z) >= 0;
    const hasWater = river.pool(x, z) > 0;
    const hasDeck = bridges.deckAt(x, z) !== null;
    expect(hasTerrain || hasWater || hasDeck, `díra v (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(true);
  }

  // 4. Rozpočet trojúhelníků: jen viditelné plochy zblízka a zjednodušená šikmá plocha z dálky.
  const stairs = buildJanackovoStairs(terrain.waterLevelAt(-872.4, 1234.9), 0);
  const tris = (gs: { index: { count: number } | null; getAttribute: (name: string) => { count: number } }[]) =>
    gs.reduce((sum, g) => sum + (g.index ? g.index.count / 3 : g.getAttribute('position').count / 3), 0);
  expect(tris([...stairs.decks, ...stairs.deckTreads, ...stairs.piers, ...stairs.stoneDetails])).toBe(182);
  expect(tris([...stairs.decks, ...stairs.farDecks, ...stairs.piers, ...stairs.farPiers])).toBe(25);
}, 30_000);
