import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { Polyline } from '../../src/core/util';
import { Player } from '../../src/player/Player';

it('Štvanická lávka propojí všechny tři přístupy v obou směrech', () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(read('world/base.bin')),
    grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, world);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
  const bridges = new Bridges(world, terrain),
    collision = new Collision(terrain, bridges);
  const points = (id: number) => {
    const p = world.bridges.find((r) => r.id === id)!.p;
    return Array.from({ length: p.length / 2 }, (_, i): [number, number] => [p[2 * i], p[2 * i + 1]]);
  };
  const north = [[1757.5, -1191.2], ...points(1109599005).slice(0, -1), ...points(1020334254)];
  const west = [[1691.2, -938.4], ...points(1020334256)];
  const south = [[1787.5, -883.6], ...points(1094085137).reverse()];
  const [x0, z0] = north[north.length - 1];
  expect(bridges.deckAt(x0, z0)).toBeCloseTo(7.2, 3);
  // Dříve chodci při míjení na první kolmici ostrovní rampy ztráceli desku.
  const [x1, z1] = west[1], dx = west[2][0] - x1, dz = west[2][1] - z1, len = Math.hypot(dx, dz);
  for (const side of [-1.18, 1.18]) {
    const x = x1 - side * dz / len, z = z1 + side * dx / len;
    const y = bridges.deckAt(x, z);
    expect(y).not.toBeNull();
    expect(Math.abs(y! - collision.feetAt(x + dx * 0.1 / len, z + dz * 0.1 / len, Infinity))).toBeLessThan(0.05);
  }
  const player = new Player(
    {
      axis: (_: string, key: string) => Number(key === 'KeyW'),
      isDown: () => false,
      pressed: () => false,
      takeEdges: () => [],
    } as never,
    collision,
  );
  try {
    for (const a of [north, west, south])
      for (const b of [north, west, south])
        if (a !== b) {
          const track = new Polyline([...a, ...b.slice(0, -1).reverse()].flat());
          let jump = 0,
            where: number[] = [],
            last = 0;
          for (let j = 0; j <= Math.ceil(track.length * 10); j++) {
            const [x, z] = track.sample(Math.min(j / 10, track.length)),
              h = collision.feetAt(x, z, Infinity);
            if (j && Math.abs(h - last) > jump) {
              jump = Math.abs(h - last);
              where = [x, z, h, last];
            }
            last = h;
          }

          expect.soft(jump, where.join()).toBeLessThan(0.05);
          player.spawn(...track.sample(0));
          for (let k = 0; k < 4000; k++) {
            const { s } = track.project(player.pos.x, player.pos.z);
            if (s >= track.length - 0.5) break;
            const [x, z] = track.sample(s + 1);
            player.update(0.05, Math.atan2(x - player.pos.x, z - player.pos.z));
          }
          const { s, d } = track.project(player.pos.x, player.pos.z);

          expect.soft(s).toBeGreaterThanOrEqual(track.length - 0.5);
          expect.soft(d).toBeLessThan(0.5);
        }
  } finally {
    player.avatar.dispose();
  }
}, 30000);
