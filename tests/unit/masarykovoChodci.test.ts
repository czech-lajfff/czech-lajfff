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
import { Pedestrians } from '../../src/city/Pedestrians';
import { FOOT_ROADS } from '../../src/city/pedLogic';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';

function banks() {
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
  const td = decodeTile(read('world/t_-2_2.bin'));
  for (const fn of world.onTileLoaded) fn({ key: '-2,2', data: td });
  while (emb.refresh()) { /* přestavba */ }
  return { col, terrain, td };
}

it('chodci na náplavce u Masarykova nábřeží stojí na viditelné ploše, ne na vyříznutém terénu', () => {
  const { col, terrain, td } = banks();

  const road = td.roads.find(r => r.id === 138244926)!;
  const groundY = (Pedestrians.prototype as unknown as { groundY(this: unknown, path: unknown, x: number, z: number): number }).groundY;
  const self = { ctx: { terrain, collision: col } }, path = { src: { road }, bridge: false };
  const floating: string[] = [];
  let checked = 0;
  for (let i = 2; i < road.p.length; i += 2) {
    const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, length = Math.hypot(dx, dz);
    for (let d = 0; d < length; d += 0.5) for (const side of [-1.5, 0, 1.5]) {
      const x = ax + dx * d / length - dz / length * side, z = az + dz * d / length + dx / length * side;
      const floor = col.quayCrownAt?.(x, z, Infinity);
      if (z < 1155 || z > 1230 || floor === undefined || terrain.quayAt(x, z) >= 0) continue;
      const above = groundY.call(self, path, x, z) - floor;
      if (above > 0.05) floating.push(`${z.toFixed(1)}/${side} (+${above.toFixed(2)})`);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(300);
  expect(floating.slice(0, 10), `${floating.length} bodů ve vzduchu`).toEqual([]);
}, 30_000);

it('chodci nevstupují na chybějící schody k náplavce, po kterých by vyskočili na zeď', () => {
  const { col, terrain, td } = banks();
  const added: { id: number; p: ArrayLike<number> }[] = [];
  const self = {
    walkVersion: 0, removeChunk() {}, ctx: { world: { manifest: {} } }, crossingWays: new Set(), places: { along: () => 1, at: () => 1 },
    sources: { add(_: string, s: { road?: { id: number; p: ArrayLike<number> } }) { if (s.road) added.push(s.road); } },
  };
  (Pedestrians.prototype as unknown as { addChunk(k: string, r: unknown, a: unknown[]): void }).addChunk.call(self, '-2,2', td.roads, []);
  const groundY = (Pedestrians.prototype as unknown as { groundY(path: unknown, x: number, z: number): number }).groundY;
  const jumps: string[] = [];
  for (const road of added) {
    if (!FOOT_ROADS.has((road as { t?: string }).t!)) continue;
    let previous: number | undefined;
    for (let i = 2; i < road.p.length; i += 2) {
      const ax = road.p[i - 2], az = road.p[i - 1], dx = road.p[i] - ax, dz = road.p[i + 1] - az, n = Math.ceil(Math.hypot(dx, dz) / 0.5);
      for (let k = 0; k <= n; k++) {
        const x = ax + dx * k / n, z = az + dz * k / n;
        if (x < -545 || x > -520 || z < 1250 || z > 1280) { previous = undefined; continue; }
        const y = groundY.call({ ctx: { terrain, collision: col } }, { src: { road }, bridge: !!(road as { bridge?: boolean }).bridge }, x, z);
        if (previous !== undefined && Math.abs(y - previous) > 0.6) jumps.push(`${road.id} ${z.toFixed(1)} (${previous.toFixed(2)} → ${y.toFixed(2)})`);
        previous = y;
      }
    }
  }
  expect(added.length).toBeGreaterThan(20);
  expect(jumps).toEqual([]);
}, 30_000);
