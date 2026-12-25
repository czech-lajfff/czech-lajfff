import { expect, it, vi } from 'vitest';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';

function setup() {
  const collision = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 },
    heightAt: () => 0, water: { pool: () => 0 } } as never, { walls: [], deckAt: () => null } as never);
  let held = false;
  const input = { axis: () => 0, isDown: (code: string) => held && code === 'Space', pressed: () => false,
    takeEdges: () => [], uiOpen: false } as unknown as Input;
  const player = new Player(input, collision);
  const emergency = vi.fn(); player.onFallEmergency = emergency;
  const tick = () => player.update(1 / 60, 0);
  return { player, collision, emergency, tick, hold: (value: boolean) => { held = value; } };
}

it('pád v režimu boha nevyvolá sanitku', () => {
  const { player, emergency, tick } = setup();
  player.spawn(0, 0); player.godMode = true; player.pos.y = 12; player.onGround = false; player.moveState = 'fall';
  for (let i = 0; i < 180 && !player.onGround; i++) tick();
  expect(player.onGround).toBe(true);
  expect(emergency).not.toHaveBeenCalled();
});

it('zachycení za římsu přeruší měření a následující krátký pád nevyvolá sanitku', () => {
  const { player, collision, emergency, tick, hold } = setup();
  collision.addTile('ledge', [{ rec: { id: 1, h: 10, p: [0,0,4,0,4,4,0,4] }, base: 0, top: 10, flatTop: true }] as never);
  player.spawn(2, -0.4); player.pos.y = 20; player.onGround = false; player.moveState = 'fall'; hold(true);
  for (let i = 0; i < 180 && String(player.moveState) !== 'hang'; i++) tick();
  expect(player.moveState).toBe('hang');
  hold(false); player.pos.set(6, 2, -1); player.vel.set(0, -1, 0); player.onGround = false; player.moveState = 'fall';
  for (let i = 0; i < 180 && !player.onGround; i++) tick();
  expect(player.onGround).toBe(true);
  expect(emergency).not.toHaveBeenCalled();
});

it('stejný vysoký pád mimo režim boha vyvolá sanitku', () => {
  const { player, emergency, tick } = setup();
  player.spawn(0, 0); player.pos.y = 12; player.onGround = false; player.moveState = 'fall';
  for (let i = 0; i < 180 && !player.onGround; i++) tick();
  expect(player.onGround).toBe(true);
  expect(emergency).toHaveBeenCalledOnce();
});

it('přechod na lezecký režim přeruší rozpracovaný pád', () => {
  const { player, emergency, tick } = setup();
  player.spawn(0, 0); player.pos.y = 20; player.onGround = false; player.moveState = 'fall';
  for (let i = 0; i < 10; i++) tick();
  player.mode = 'climbing'; tick();
  player.mode = 'foot'; player.pos.y = 2; player.vel.set(0, -1, 0); player.onGround = false; player.moveState = 'fall';
  for (let i = 0; i < 180 && !player.onGround; i++) tick();
  expect(player.onGround).toBe(true);
  expect(emergency).not.toHaveBeenCalled();
});
