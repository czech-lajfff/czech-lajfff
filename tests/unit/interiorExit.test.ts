import { describe, expect, it, vi } from 'vitest';
import { interiorExitSpot, loadedSpot, streetExitSpot } from '../../src/interiors/interiorExit';
import { Collision } from '../../src/world/Collision';

const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 5, water: { pool: () => 0, levels: [0] } };
const bridges = { walls: [], deckAt: () => null };
const open = { blocksExit: () => false, freeSpot: () => null };

describe('návrat z interiéru', () => {
  it('běžnou novou překážku vyřeší místní korekcí bez hledání přes inside', () => {
    const inside = vi.fn(() => false);
    const resolve = vi.fn((x: number, z: number) => ({ x: x > 0 ? x - 0.35 : x, z, hit: false, nx: 0, nz: 0 }));
    const spot = interiorExitSpot({ groundAt: () => ({ y: 5, water: false, bridge: false, level: 5 }), inside, resolve, ...open }, { x: 1, z: 2, heightHint: 5 });
    expect(spot).toEqual({ x: 0.65, z: 2, heightHint: 5 });
    expect(inside).not.toHaveBeenCalled();
  });

  it('když místní korekce zůstane v kolizi, najde volné místo na stejné vrstvě', () => {
    const resolve = vi.fn((x: number, z: number) => ({ x, z, hit: Math.hypot(x, z) < 1, nx: 0, nz: 0 }));
    const inside = vi.fn(() => false);
    const spot = interiorExitSpot(
      { groundAt: () => ({ y: 5, water: false, bridge: false, level: 5 }), inside, resolve, ...open },
      { x: 0, z: 0, heightHint: 5 },
    );
    expect(Math.hypot(spot.x, spot.z)).toBeGreaterThanOrEqual(1);
    expect(resolve(spot.x, spot.z).hit).toBe(false);
    expect(inside).toHaveBeenCalled();
  });

  it('ze zaplněného úzkého průchodu vybere volné místo mimo kolizi i na skutečné mřížce', () => {
    const c = new Collision(terrain as never, bridges as never);
    c.addSegs('audit:corridor', [
      { ax: -0.25, az: -3, bx: -0.25, bz: 3, base: 4, top: 8, id: -1 },
      { ax: 0.25, az: -3, bx: 0.25, bz: 3, base: 4, top: 8, id: -1 },
    ]);
    const spot = interiorExitSpot(c, { x: 0, z: 0, heightHint: 5 });
    expect(c.resolve(spot.x, spot.z, 0.35, 5, 1.8).hit).toBe(false);
    expect(c.inside(spot.x, spot.z, 5.5)).toBe(false);
    // ven podél zdí za konec průchodu, ne skrz zeď vedle
    expect(Math.abs(spot.z)).toBeGreaterThan(3);
    expect(c.blocksExit({ x: 0, y: 5, z: 0 }, { x: spot.x, y: 5, z: spot.z })).toBe(false);
  });

  it('nepustí návrat do vody a najde sousední suché místo', () => {
    const groundAt = vi.fn((x: number, _z: number) => ({ y: 5, water: x <= 2, bridge: false, level: 5 }));
    const resolve = vi.fn((x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }));
    const spot = interiorExitSpot({ groundAt, inside: () => false, resolve, ...open }, { x: 0, z: 0, heightHint: 5 });
    expect(groundAt(spot.x, spot.z).water).toBe(false);
    expect(spot.x).toBeGreaterThan(2);
  });

  it('dá přednost místu, ke kterému nevede cesta přes zeď', () => {
    const resolve = (x: number, z: number) => ({ x, z, hit: Math.hypot(x, z) < 1, nx: 0, nz: 0 });
    const spot = interiorExitSpot({
      groundAt: () => ({ y: 5, water: false, bridge: false, level: 5 }), inside: () => false, resolve,
      blocksExit: (_from, to) => to.x > -0.5, freeSpot: () => null,
    }, { x: 0, z: 0, heightHint: 5 });
    expect(spot.x).toBeLessThanOrEqual(-0.5);
  });

  it('bez volného místa v okolí použije nejbližší suchý povrch a výšku vstupu nepředá', () => {
    const freeSpot = vi.fn(() => ({ x: 70, z: 0 }));
    const spot = interiorExitSpot({
      groundAt: () => ({ y: 5, water: true, bridge: false, level: 5 }), inside: () => false, blocksExit: () => false,
      resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }), freeSpot,
    }, { x: 0, z: 0, heightHint: 5 });
    expect(freeSpot).toHaveBeenCalledOnce();
    expect(spot).toEqual({ x: 70, z: 0 });
  });
});

describe('uložená poloha při načtení', () => {
  const at = (inside: boolean, water = false) => ({
    groundAt: () => ({ y: 5, water, bridge: false, level: 5 }), blocksExit: () => false, freeSpot: () => null,
    inside: (x: number, z: number) => inside && Math.hypot(x, z) < 4,
    resolve: (x: number, z: number) => ({ x, z, hit: false, nx: 0, nz: 0 }),
  });

  it('volné místo ani plavání nemění', () => {
    expect(loadedSpot(at(false), 1, 2, 5)).toEqual({ x: 1, z: 2, heightHint: 5 });
    expect(loadedSpot(at(false, true), 1, 2, 5)).toEqual({ x: 1, z: 2, heightHint: 5 });
  });

  it('z domu hráče přesune ven', () => {
    const spot = loadedSpot(at(true), 0, 0, 5);
    expect(Math.hypot(spot.x, spot.z)).toBeGreaterThanOrEqual(4);
  });

  it('dům, který se s kótou IPR zvedl (#1419), hráče na staré střeše neuvězní a hráče u zdi neposune', () => {
    const p = Float32Array.of(-10, -10, 10, -10, 10, 10, -10, 10);
    const city = (h: number) => {
      const c = new Collision(terrain as never, bridges as never);
      c.addTile('0,0', [{ rec: { id: 1, h, p }, base: 5, top: 5 + h, flatTop: true }]);
      return c;
    };
    const hint = 9.3 + 0.1;
    expect(loadedSpot(city(4.3), 2, 3, hint)).toEqual({ x: 2, z: 3, heightHint: hint });
    const c = city(20), spot = loadedSpot(c, 2, 3, hint), y = c.groundAt(spot.x, spot.z, spot.heightHint).y;
    expect(c.inside(spot.x, spot.z, y + 0.5)).toBe(false);
    expect(c.resolve(spot.x, spot.z, 0.3, y, 1.8).hit).toBe(false);
    expect(loadedSpot(c, 10.6, 0, 5)).toEqual({ x: 10.6, z: 0, heightHint: 5 });
  });
});

it('při vstupu z vozovky hledá chodník u dveří, ne přes ulici od místa stisku E', () => {
  const collision = new Collision(terrain as never, bridges as never);
  const road = { t: 'residential', w: 3.5, p: [2, -20, 2, 20] };
  const world = { tilesNear: () => [{ data: { roads: [road] } }] } as never;
  const door = { x: 0, z: 0 };
  const at = streetExitSpot(collision, { x: 2.1, z: 0, heightHint: 5 }, world, door);
  expect(at.x).toBeLessThanOrEqual(0.25);
  expect(Math.hypot(at.x, at.z)).toBeLessThanOrEqual(3);
  const safe = { x: -1, z: 0, heightHint: 5 };
  expect(streetExitSpot(collision, safe, world, door)).toEqual(safe);
});
