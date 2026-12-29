import { expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import type { Player } from '../../src/player/Player';
import { walk } from '../lib/bridgeWalk';

it('měří celý pád i za koncem sondy, bez výstupu a bez poklesu po svahu', () => {
  const pos = { x: 0, y: 0, z: 0 };
  const heights = [9, 8, 11, 10.6, 10.1, 9.5];
  const player = {
    pos, onGround: true,
    collision: { streetAt: () => ({ y: 10 }) },
    spawn(_: number, _z: number, _h: number, y: number) { pos.y = y; },
    update() {
      pos.x += 0.2;
      pos.y = heights.shift()!;
      this.onGround = heights.length >= 3 || heights.length === 0;
    },
  };
  const drops: number[] = [];
  walk(player as unknown as Player, { id: 1, line: new Polyline([0, 0, 1, 0]), bridge: true, lo: 0, hi: 1 }, 1,
    fall => drops.push(fall.drop));
  expect(drops).toEqual([1.5]);
});

it.each([250682927, 250682929])('chodník na mostě Legií %i startuje v režimu pádů na mostovce, ne pod mostem', (id) => {
  const spawns: number[] = [];
  const pos = { x: 0, y: 0, z: 0 };
  const player = {
    pos, onGround: true,
    collision: { streetAt: () => ({ y: 3 }), bridges: { deckAt: () => 8 } },
    spawn(_x: number, _z: number, _h: number, y: number) { pos.y = y; spawns.push(y); },
    update() { pos.x += 0.2; },
  };
  walk(player as unknown as Player, { id, line: new Polyline([0, 0, 1, 0]), bridge: true, lo: 0, hi: 1 }, 1, () => {});
  expect(spawns[0]).toBe(8);
});
