// Revize 981 F: horní mez kolize u budov se střechou IPR vyšší než OSM.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { iprDigest, loadBuildingIpr } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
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
