import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { charlesPedestrianPaths } from '../../src/world/charlesTerracePaths';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { walker } from '../lib/bridgeWalk';
import { Polyline } from '../../src/core/util';
import { Player } from '../../src/player/Player';

it('Schody na Kampu navazují na podesty při chůzi i běhu v obou směrech', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(read('world/base.bin')),
    grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const bridges = new Bridges(world, terrain),
    collision = new Collision(terrain, bridges);
  const runs = bridges.kampaStairs;
  expect(runs).toHaveLength(7);
  const tile = decodeTile(read('world/t_-2_0.bin'));
  const paths = charlesPedestrianPaths('-2,0', tile.roads, runs);
  for (const [index, id] of [93486560, 494691191, 494691190, 93484478, 494691189, 494691188, 93484357].entries()) {
    const road = paths.find((r) => r.id === id)!;
    const run = runs[index];
    expect(road.bridge).toBe(1);
    expect(tile.roads.find((r) => r.id === id)!.bridge).toBeFalsy();
    const [x, z, u, v] = road.p;
    expect(collision.feetAt(x, z)).toBeCloseTo(run.ha, 2);
    expect(collision.feetAt(u, v)).toBeCloseTo(run.hb, 2);
  }
  let running = false;
  const player = new Player(
    {
      axis: (_: string, key: string) => Number(key === 'KeyW'),
      isDown: (key: string) => running && key === 'ShiftLeft',
      pressed: () => false,
      takeEdges: () => [],
    } as never,
    collision,
  );
  try {
    for (const arm of [0, 3]) {
      const path = runs.slice(arm, arm + 3).concat(runs[6]);
      // Stejné dotazy na povrch jako pro kolo v ose a psa po boku chodce.
      for (const r of path) {
        const dx = r.bx - r.ax,
          dz = r.bz - r.az,
          len = Math.hypot(dx, dz);
        const n = Math.ceil(len / 0.1);
        let y = r.ha,
          worst = 0;
        for (let k = 0; k <= n; k++) {
          const x = r.ax + (k * dx) / n,
            z = r.az + (k * dz) / n;
          const ground = collision.groundAt(x, z, y).y;
          worst = Math.max(worst, Math.abs(ground - y));
          y = ground;
          for (const side of [-0.7, 0.7]) {
            const dog = collision.feetAt(x - (side * dz) / len, z + (side * dx) / len, y + 0.5);
            worst = Math.max(worst, Math.abs(dog - y));
          }
        }
        expect.soft(worst, JSON.stringify(r)).toBeLessThan(0.17);
        expect.soft(y).toBeCloseTo(r.hb, 2);
      }
      const points = [[path[0].ax, path[0].az], ...path.map((r) => [r.bx, r.bz])];
      for (const reverse of [false, true])
        for (const sprint of [false, true]) {
          running = sprint;
          const line = new Polyline((reverse ? [...points].reverse() : points).flat());
          player.stamina = 1;
          player.spawn(...line.sample(0));
          let jump = 0;
          for (let i = 0; i < 1500; i++) {
            const { s } = line.project(player.pos.x, player.pos.z);
            if (s >= line.length - 0.25) break;
            const [x, z] = line.sample(Math.min(s + 0.45, line.length)),
              prev = player.pos.y;
            player.update(1 / 60, Math.atan2(x - player.pos.x, z - player.pos.z));
            jump = Math.max(jump, Math.abs(player.pos.y - prev));
          }
          const { s, d } = line.project(player.pos.x, player.pos.z);
          const info = JSON.stringify({ arm, reverse, sprint, s, d, jump, pos: player.pos.toArray() });
          expect.soft(s, info).toBeGreaterThanOrEqual(line.length - 0.25);
          expect.soft(d, info).toBeLessThan(0.35);
          expect.soft(jump, info).toBeLessThan(0.17);
        }
    }
  } finally {
    player.avatar.dispose();
  }
}, 30000);

it('237667635 a 237667636 vedou ze Saské na Karlův most v obou směrech', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const collision = new Collision(terrain, new Bridges(base, terrain));
  const roads = decodeTile(read('world/t_-3_0.bin')).roads;
  const stair = roads.find(r => r.id === 237667635)!;
  const landing = roads.find(r => r.id === 237667636)!;
  const line = new Polyline([...stair.p, ...landing.p.slice(2)]);
  const run = new Polyline(Array.from(stair.p));
  const [mx, mz, heading] = run.sample(run.length / 2);
  const x = (offset: number) => mx + Math.cos(heading) * offset;
  const z = (offset: number) => mz - Math.sin(heading) * offset;
  for (const side of [-1, 1]) {
    expect(collision.bridges.deckAt(x(side * 0.85), z(side * 0.85))).not.toBeNull();
    expect(collision.bridges.deckAt(x(side * 0.89), z(side * 0.89))).toBeNull();
  }
  expect(collision.bridges.deckAt(stair.p[0] - 0.003, stair.p[1] + 0.1)).toBeNull();
  for (const dir of [-1, 1]) {
    const player = walker(collision);
    const from = dir > 0 ? 0 : line.length, to = dir > 0 ? line.length : 0;
    const [x, z, h] = line.sample(from);
    player.spawn(x, z, h, dir > 0 ? terrain.heightAt(x, z) : collision.bridges.deckAt(x, z)!);
    const [tx, tz] = line.sample(to);
    for (let step = 0; step < 300 && Math.hypot(player.pos.x - tx, player.pos.z - tz) > 0.18; step++) {
      const along = line.project(player.pos.x, player.pos.z).s;
      const [u, v] = line.sample(along + dir * 0.45), before = player.pos.y;
      player.update(0.05, Math.atan2(u - player.pos.x, v - player.pos.z));
      expect(Math.abs(player.pos.y - before)).toBeLessThan(0.35);
    }
    expect(Math.hypot(player.pos.x - tx, player.pos.z - tz)).toBeLessThan(0.25);
    expect(player.pos.y).toBeCloseTo(dir > 0 ? collision.bridges.deckAt(tx, tz)! : terrain.heightAt(tx, tz), 0);
  }
});
