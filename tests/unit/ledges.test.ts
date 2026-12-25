import { expect, it } from 'vitest';
import { findGrip } from '../../src/player/ledges';
import { nextMove, type MoveInput } from '../../src/player/moveState';

const wall = { ax: -2, az: 0, bx: 2, bz: 0, top: 2.4, base: 0, id: 1 };
it('najde líc v dosahu, bez závislosti na pořadí konců', () => {
  for (const seg of [wall, { ...wall, ax: 2, bx: -2 }]) {
    const g = findGrip([seg], 1, 0.6, -0.5, 0);
    expect(g?.seg).toBe(seg);
    expect(g?.nz).toBe(-1);
    expect(g?.z).toBeCloseTo(-0.36);
  }
  expect(findGrip([wall], 1, 0, -0.5, 0)).toBeNull();
  expect(findGrip([wall], 3, 0.6, -0.5, 0)).toBeNull();
  expect(findGrip([wall], 1, 0.6, -0.5, Math.PI)).toBeNull();
});
it('nechytí vzdálenější hranu skrz vysokou stěnu', () => {
  const block = { ...wall, az: -0.2, bz: -0.2, top: 10 };
  for (const segs of [[wall, block], [block, wall]]) expect(findGrip(segs, 1, 0.6, -0.5, 0)).toBeNull();
});
it('přitažení z visu má větší rozsah než výlez ze stoje', () => {
  const i: MoveInput = { grounded: false, vy: 0, moving: false, running: false, actionPressed: true,
    gripHeld: true, sideways: false, finished: false, ledge: { rise: 1.8, clearAbove: true, clearSide: false } };
  expect(nextMove('hang', i)).toBe('climb');
  expect(nextMove('idle', { ...i, grounded: true })).toBe('jump');
});
it('na nájezdu k mostu bere výšku parapetu v místě rukou', () => {
  const seg = { ...wall, top: 3.4, topB: 1.4 };
  expect(findGrip([seg], 1, 0.4, -0.4, 0)?.top).toBeCloseTo(1.9);
  expect(findGrip([seg], -1, 0.4, -0.4, 0)).toBeNull();
});

it('načte skutečný líc římsy jen po dobu života dlaždice; parapet nemění kolizi chůze', async () => {
  const { Collision } = await import('../../src/world/Collision');
  const { probeGrip, slideGrip } = await import('../../src/player/ledges');
  const terrain = { bbox: { minX: -50, minZ: -50, maxX: 50, maxZ: 50 }, heightAt: () => 0, water: { pool: () => 0 } };
  const parapet = { ...wall, ax: 10, bx: 15 };
  const c = new Collision(terrain as never, { walls: [], parapets: [parapet], deckAt: () => null } as never);
  const p = Float32Array.of(0,0, 4,0, 4,-0.4, 0,-0.4);
  c.addTile('dum', [{ rec: { id: 2, h: 12, p: [0,0,4,0,4,4,0,4] }, base: 0, top: 12, ledges: [{ y: 10, p }] }] as never);
  const g = probeGrip(c, 2, 8.3, -0.8, 0)!;
  expect(g.top).toBe(10);
  expect(g.z).toBeCloseTo(-0.76);
  c.removeTile('dum');
  expect(probeGrip(c, 2, 8.3, -0.8, 0)).toBeNull();
  const rail = probeGrip(c, 14.99, 0.6, -0.4, 0)!;
  expect(rail.seg).toBe(parapet);
  expect(slideGrip(c, rail, -0.02)).toBeNull(); // konec hrany je při pohledu na jih vlevo
  expect(c.climbTarget(rail.x, rail.z, rail.y, 0, 1.95, rail)).toBeNull();
  expect(c.resolve(12, -0.1, 0.35, 0.6).hit).toBe(false);
});

it('stisk a držení skoku uvnitř místnosti nepoužije venkovní římsy', async ({ onTestFinished }) => {
  const { Player } = await import('../../src/player/Player');
  const { InteriorCollision } = await import('../../src/interiors/InteriorCollision');
  const room = new InteriorCollision({ x0: -4, x1: 4, z0: -4, z1: 4 }, []);
  let jump = true;
  const input = { axis: () => 0, pressed: () => jump, isDown: (key: string) => key === 'Space' };
  const player = new Player(input as never, room as never);
  onTestFinished(() => player.avatar.dispose());
  player.spawn(0, 0);
  player.update(1 / 60, 0);
  jump = false;
  player.update(1 / 60, 0);
  expect(player.pos.y).toBeGreaterThan(0.05);
  expect(player.onGround).toBe(false);
  for (let i = 0; i < 60; i++) player.update(1 / 60, 0);
  expect(player.onGround).toBe(true);
  expect(player.moveState).toBe('idle');
});
