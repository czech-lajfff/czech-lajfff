import { expect, it } from 'vitest';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';
import type { SpringEdge } from '../../src/player/heroMotion';

it('uvolnění klávesy po plachtění na zemi znovu neodpálí pružiny', () => {
  let held = false;
  const edges: SpringEdge[] = [];
  const input = {
    uiOpen: false, axis: () => 0, value: () => 0, pressed: () => false,
    isDown: (code: string) => code === 'Space' && held,
    takeEdges: () => edges.splice(0),
  };
  const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 },
    heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
  const collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  const player = new Player(input as never, collision);
  player.setHeroTrial(true);
  player.spawn(0, 0);
  const tick = () => player.update(1 / 60, 0);
  held = true; edges.push('press');
  for (let i = 0; i < 30; i++) tick();
  held = false; edges.push('release'); tick();
  expect(player.onGround).toBe(false);
  held = true; edges.push('press');
  for (let i = 0; i < 600 && !player.onGround; i++) tick();
  expect(player.onGround).toBe(true);
  held = false; edges.push('release');
  for (let i = 0; i < 30; i++) tick();
  expect(player.onGround).toBe(true);
  expect(player.pos.y).toBeCloseTo(0);
  held = true; edges.push('press'); tick();
  held = false; edges.push('release'); tick();
  expect(player.onGround).toBe(false);
});
