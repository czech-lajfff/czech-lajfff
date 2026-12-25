import { expect, it } from 'vitest';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import { buoyancy, reachableBank, swimDrain } from '../../src/player/swim';
import type { Collision } from '../../src/world/Collision';

it('rychlejší vstup ponoří hlouběji, ne pod dno; vztlak nezávisí na FPS', () => {
  function run(v: number, hz: number) {
    let y = 8.3, min = y;
    for (let i = 0; i < hz * 6; i++) {
      ({ y, vy: v } = buoyancy(y, v, 9, 5, 1 / hz));
      min = Math.min(min, y);
    }
    return { min, y };
  }
  expect(run(-25, 30).min).toBeLessThan(run(-4, 30).min);
  expect(run(-80, 60).min).toBe(5);
  expect(run(-10, 30).y).toBeCloseTo(run(-10, 120).y, 7);
  expect(run(-10, 30).y).toBeCloseTo(7.85, 4);
});
it('výlez jen u hladiny na nízkou hranu, v zimě rychlejší úbytek', () => {
  expect(reachableBank(1.85, 3, 4)).toBe(true);
  expect(reachableBank(0, 3, 4)).toBe(false);
  expect(reachableBank(1.85, 3, 7)).toBe(false);
  expect(swimDrain(1)).toBeGreaterThan(swimDrain(7));
});
it('unavený plavec se od vysokého břehu odlepí i proti proudu', () => {
  // Kousek Masarykova nábřeží, kde proud teče na sever (-z) a vysoký břeh končí na z = 918,5.
  const collision = {
    groundAt: (x: number, z: number) => z > 918.5
      ? { y: -1.35, water: true, bridge: false, level: 1.15 }
      : { y: 3.8, water: false, bridge: false, level: 3.8 },
    resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }),
    limitAscent: (_x: number, _z: number, _from: number, to: number) => to,
    climbTarget: () => null,
    buildingSupportNear: () => undefined,
  } as unknown as Collision;
  let held = false;
  const input = { uiOpen: false, axis: (_neg: string, pos: string) => held && pos === 'KeyW' ? 1 : 0,
    isDown: () => false, pressed: () => false, takeEdges: () => [] } as unknown as Input;
  const player = new Player(input, collision);
  player.spawn(-531, 918.51, 0);
  expect(player.swimming).toBe(true);
  player.stamina = 0;
  held = true;
  for (let i = 0; i < 300; i++) player.update(1 / 60, 0);
  expect(player.pos.z).toBeGreaterThan(918.95);
  expect(player.swimming).toBe(true);
  player.avatar.dispose();
});
