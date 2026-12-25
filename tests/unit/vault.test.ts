import { afterEach, expect, it } from 'vitest';
import { Vector3 } from 'three';
import type { Input } from '../../src/core/Input';
import { Player } from '../../src/player/Player';
import { Collision } from '../../src/world/Collision';

const made: Player[] = [];
afterEach(() => { for (const p of made.splice(0)) p.avatar.dispose(); });

function world(top: number, heightAt: (x: number, z: number) => number = () => 0): Collision {
  const c = new Collision({ bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt, water: { pool: () => 0, levelAt: () => 0 } } as never,
    { walls: [], deckAt: () => null } as never);
  c.addSegs('fence', [{ ax: -5, az: 3, bx: 5, bz: 3, base: 0, top, id: -1 }]);
  return c;
}

/** Rozběh proti plotu 3 m před hráčem, stisk mezerníku metr před ním. */
function run(c: Collision, sprint = true) {
  let press = false;
  const p = new Player({ uiOpen: false, axis: (_n: string, pos: string) => pos === 'KeyW' ? 1 : 0, isDown: (k: string) => sprint && k === 'ShiftLeft',
    pressed: (k: string) => k === 'Space' && press, takeEdges: () => [] } as unknown as Input, c);
  made.push(p);
  p.spawn(0, -1);
  let vaulted = false, slowest = Infinity, over = 0; // over = výška boků nad překážkou
  for (let i = 0; i < 90; i++) {
    press = !vaulted && p.pos.z > 2.1 && p.onGround;
    p.update(1 / 60, 0);
    if (p.moveState === 'vault') { vaulted = true; slowest = Math.min(slowest, p.speed); if (Math.abs(p.pos.z - 3) < 0.1) over = p.avatar.bones[0].getWorldPosition(new Vector3()).y; }
  }
  return { p, vaulted, slowest, over };
}

it('běžec přeskočí metrový plot bez zastavení a dopadne za ním', () => {
  const r = run(world(1));
  expect(r.vaulted).toBe(true);
  expect(r.over).toBeGreaterThan(1.2);
  expect(r.slowest).toBeGreaterThan(2.5);
  expect(r.p.pos.z).toBeGreaterThan(3.8);
  expect(r.p.onGround).toBe(true);
});

it('vysokou zeď, chůzi, sráz ani překážku za plotem nepřeskočí', () => {
  expect(run(world(1.6)).vaulted).toBe(false);
  expect(run(world(1), false).vaulted).toBe(false);
  expect(world(1, (_x, z) => z > 3.2 ? -6 : 0).vaultTarget(0, 2, 0, 0)).toBeNull();
  const blocked = world(1);
  blocked.addSegs('house', [{ ax: -5, az: 3.7, bx: 5, bz: 3.7, base: 0, top: 9, id: 2 }]);
  expect(blocked.vaultTarget(0, 2, 0, 0)).toBeNull();
  expect(world(1).vaultTarget(0, 2, 0, 0)).toMatchObject({ x: 0, y: 0, top: 1 });
});

it('náraz uprostřed přeskoku dráhu zruší', () => {
  const p = run(world(1)).p as unknown as { vault: unknown; bikeImpact(speed: number): void };
  p.vault = {};
  p.bikeImpact(3);
  expect(p.vault).toBeNull();
});
