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
