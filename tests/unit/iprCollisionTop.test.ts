// Revize 981 F: horní mez kolize u budov se střechou IPR vyšší než OSM.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iprDigest, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { DRONE_RADIUS } from '../../src/vehicles/droneSpace';
import { droneWorld } from '../../src/vehicles/droneWorld';
import { Vehicle } from '../../src/vehicles/Vehicles';
import { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof, iprCollisionTop } from '../../src/world/iprRoof';

const data = (file: string): ArrayBuffer => Uint8Array.from(readFileSync(new URL(`../../public/data/${file}`, import.meta.url))).buffer;
const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
const bridges = { walls: [], deckAt: () => null };

afterEach(() => vi.unstubAllGlobals());

describe('Kolize budov se střechou IPR', () => {
  it('stěny a obrys sahají do vrcholu krytiny IPR, přízemí se nemění', () => {
    const c = new Collision(terrain as never, bridges as never);
    const p = [0, 0, 20, 0, 20, 20, 0, 20];
    c.addTile('a', [{ rec: { id: 1, h: 4.3, p }, base: 0, top: 4.3, collisionTop: 18.5 }] as never);
    expect(c.inside(10, 10, 12)).toBe(true);
    expect(c.inside(10, 10, 19)).toBe(false);
    expect(c.rayDistance(-10, 10, 30, 10, 12)).toBeCloseTo(10, 1);
    expect(c.resolve(-0.2, 10, 0.4, 0).hit).toBe(true);
    // Bez IPR stejný dům končí ve 4,3 m.
    const osm = new Collision(terrain as never, bridges as never);
    osm.addTile('a', [{ rec: { id: 1, h: 4.3, p }, base: 0, top: 4.3 }] as never);
    expect(osm.inside(10, 10, 12)).toBe(false);
    expect(osm.rayDistance(-10, 10, 30, 10, 12)).toBeGreaterThan(39);
  });

  it('pozdní výšku odloží pod hráčem a potom upraví obrys i stěny bez změny opěrné plochy', () => {
    const collision = new Collision(terrain as never, bridges as never);
    const infos = [{ rec: { id: 1, h: 4.3, p: [0, 0, 20, 0, 20, 20, 0, 20] }, base: 0, top: 4.3, flatTop: true }];
    const tops = new Float32Array([0, 18.5]);
    collision.addTile('a', infos as never, [], undefined, undefined, true);
    expect(collision.updateIprTops('a', infos as never, tops, [{ x: 10, z: 10, radius: 1 }])).toBe(false);
    expect(collision.inside(10, 10, 12)).toBe(false);
    expect(collision.rayDistance(-10, 10, 30, 10, 12)).toBeGreaterThan(39);
    expect(collision.groundAt(10, 10, 4.3).y).toBeCloseTo(4.3);

    expect(collision.updateIprTops('a', infos as never, tops, [{ x: -3, z: 10, radius: 1 }])).toBe(true);
    expect(collision.inside(10, 10, 12)).toBe(true);
    expect(collision.rayDistance(-10, 10, 30, 10, 12)).toBeCloseTo(10, 1);
    expect(collision.resolve(-0.2, 10, 0.4, 12).hit).toBe(true);
    expect(collision.groundAt(10, 10, 4.3).y).toBeCloseTo(4.3);
  });

  it('nepřidá stěnu do dronu, který odlétá, zatímco hráč je mimo obrys', () => {
    const collision = new Collision(terrain as never, bridges as never);
    const infos = [{ rec: { id: 1, h: 4.3, p: [0, 0, 20, 0, 20, 20, 0, 20] }, base: 0, top: 4.3 }];
    const tops = new Float32Array([0, 18.5]);
    collision.addTile('a', infos as never, [], undefined, undefined, true);
    const world = droneWorld(collision, terrain as never);
    const player = { x: -3, z: 10, radius: 1 };
    const from = { x: -0.08, y: 12, z: 10 };
    const to = { ...from, x: -0.09 };
    expect(collision.updateIprTops('a', infos as never, tops, [player, { ...from, radius: DRONE_RADIUS }])).toBe(false);
    expect(world.sweep(from, to, DRONE_RADIUS)).toBeNull();

    expect(collision.updateIprTops('a', infos as never, tops, [player, { ...from, x: -2, radius: DRONE_RADIUS }])).toBe(true);
    expect(world.sweep(from, to, DRONE_RADIUS)?.fraction).toBe(0);
  });

  it.each(['car', 'plane'] as const)('počká, až kolizní obrys vozidla (%s) opustí zeď', kind => {
    const collision = new Collision(terrain as never, bridges as never);
    const infos = [{ rec: { id: 1, h: 4.3, p: [0, 0, 20, 0, 20, 20, 0, 20] }, base: 0, top: 4.3 }];
    const tops = new Float32Array([0, 18.5]);
    collision.addTile('a', infos as never, [], undefined, undefined, true);
    const vehicle = new Vehicle(kind, -1.6, 10, Math.PI / 2, '#fff');
    vehicle.pos.y = 12;
    const player = { x: vehicle.pos.x, z: vehicle.pos.z, radius: 1 };
    const body = { x: vehicle.pos.x, z: vehicle.pos.z, radius: vehicle.wallCollisionRadius };
    expect(body.radius).toBeGreaterThan(Math.abs(body.x));
    if (kind === 'car') expect(vehicle.spec.radius).toBeLessThan(Math.abs(body.x));
    expect(collision.updateIprTops('a', infos as never, tops, [player, body])).toBe(false);
    expect(collision.rayDistance(-10, 10, 10, 10, 12)).toBeGreaterThan(19);

    expect(collision.updateIprTops('a', infos as never, tops, [player, { ...body, x: -5 }])).toBe(true);
    expect(collision.rayDistance(-10, 10, 10, 10, 12)).toBeCloseTo(10, 1);
  });

  it('R03: 0/−1 slot 526 (OSM 4,3 m) zvedne, slot 518 (OSM výš než IPR) ponechá', async () => {
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', async (url: string) => new Response(data(url.slice(1))));
    const terrainBytes = unpackTerrainSync(data('terrain.bin')), world = decodeTerrain(terrainBytes);
    const bytes = data(`world/${tileFile(0, -1)}`);
    const bound = await loadBuildingIpr('/', 0, -1, world.waterLevelAsl, await iprDigest(terrainBytes), async () => bytes);
    const records = decodeTile(bytes).buildings;
    const top = (id: number) => {
      const rec = records.find(b => b.id === id)!;
      const hs = Array.from({ length: rec.p.length / 2 }, (_, i) => sampleHeight(world, rec.p[2 * i], rec.p[2 * i + 1]));
      const roof = fitIprRoof(rec, bound!.get(id)!, Math.min(...hs))!;
      expect(roof).not.toBeNull();
      const osmTop = Math.max(...hs) + rec.h;
      return { osmTop, h: rec.h, eave: roof.eave, top: iprCollisionTop(roof, osmTop) };
    };
    const low = top(173770453);
    expect(low.h).toBe(4.3);
    expect(low.top).toBeGreaterThan(low.eave);
    expect(low.top! - low.osmTop).toBeGreaterThan(14);
    const high = top(142744375);
    expect(high.top).toBeUndefined();
  });
});
