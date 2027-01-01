// U nárožního domu 142323344 kryje pruh mezi chodníkem a zdí dlažba, ne asfaltová výplň ulice (tmavé klíny).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { footDatum } from '../../src/world/terminalFacade';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRoads } from '../../tools/lib/road-files.mjs';

const read = (file: string) => readFileSync(`public/data/${file}`);

it('u paty nárožního domu není vidět asfaltová výplň', () => {
  const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
  fitStartTerrain(grid, decodeBase(unpackWorldSync(read('world/base.bin'))));
  levelStreetGround(grid);
  const geo = new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(unpackWorldSync(read('world/t_-1_3.bin'))), grid);
  const asphalt: number[][] = [];
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const ids = [g.index[i], g.index[i + 1], g.index[i + 2]];
    if (ids.every((j) => g.road[4 * j + 2] === 50 && g.color[3 * j] === 0x51)) asphalt.push(ids.flatMap((j) => [g.position[3 * j], g.position[3 * j + 2]]));
  }
  const covered = (x: number, z: number) => asphalt.some(([ax, az, bx, bz, cx, cz]) => {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    return u >= 0 && v >= 0 && u + v <= 1;
  });
  // pruh podél severního a západního průčelí
  const near: [number, number][] = [];
  for (let s = 0; s <= 1; s += 0.01) near.push([-495.2 + 19 * s, 1774.7 - 2.4 * s - 0.6], [-495.2 + 2.7 * s - 0.5, 1774.7 + 20.7 * s]);
  expect(near.filter(([x, z]) => covered(x, z))).toEqual([]);
  // mezi zdí a chodníkem není škvíra (v noci ostrá tmavá linka pod výklady) a povrch kouká vzhůru
  const up: number[][] = [];
  for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) {
    const t = [g.index[i], g.index[i + 1], g.index[i + 2]].flatMap((j) => [g.position[3 * j], g.position[3 * j + 1], g.position[3 * j + 2]]);
    if (t[1] > 7.4 && (t[5] - t[2]) * (t[6] - t[0]) - (t[3] - t[0]) * (t[8] - t[2]) > 0) up.push(t);
  }
  const paved = (x: number, z: number) => up.some(([ax, , az, bx, , bz, cx, , cz]) => {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6;
  });
  const holes: string[] = [];
  for (const [ax, az, bx, bz, nx, nz] of [[-495.2, 1774.7, -492.5, 1795.4, -0.99, 0.13], [-495.2, 1774.7, -476.2, 1772.3, -0.13, -0.99]])
    for (let s = 0; s <= 0.99; s += 0.02) for (let w = 0.03; w <= 1; w += 0.05) {
      const x = ax + (bx - ax) * s + nx * w, z = az + (bz - az) * s + nz * w;
      if (!paved(x, z)) holes.push(`${x.toFixed(2)},${z.toFixed(2)}`);
    }
  expect(holes).toEqual([]);
  // u zdi neleží dlažba pod patou domu (jinak je vidět tmavá stěna základu)
  const top = (x: number, z: number) => Math.max(...up.map(([ax, ay, az, bx, by, bz, cx, cy, cz]) => {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz), u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    return u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6 ? u * ay + v * by + (1 - u - v) * cy : -Infinity;
  }));
  for (let s = 0.02; s <= 0.99; s += 0.02) expect(top(-495.2 + 2.7 * s - 0.99 * 0.005, 1774.7 + 20.7 * s + 0.13 * 0.005)).toBeGreaterThan(footDatum(142323344, 0));
}, 120_000);
