import { preparedTest } from '../lib/preparedTest';
import { worldNear } from '../lib/worldNear';
import { GameTime } from '../../src/core/GameTime';
import { readFileSync } from 'node:fs';
import { Color, type Mesh, Scene, Vector3 } from 'three';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import type { WorldStream, TileListener, LoadedTile } from '../../src/world/WorldStream';
import type { Collision } from '../../src/world/Collision';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { vi, describe, expect, it } from 'vitest';
import { Embankments, crownY, fitQuays, quayTiles, shoreSpans } from '../../src/world/embankment';

describe('kamenné nábřeží', () => {
  it('nezdvojí úsek na švu, normály obou pořadí míří na souš', () => {
    for (const p of [[490, 0, 510, 0, 510, 20, 490, 20, 490, 0], [490, 0, 490, 20, 510, 20, 510, 0, 490, 0]]) {
      const tiles = shoreSpans(p, (_x, z) => z === 0);
      expect(tiles.size).toBe(2);
      const segs = [...tiles.values()].flat();
      expect(segs.reduce((n, s) => n + s.b.s - s.a.s, 0)).toBe(20);
      expect(segs.every(s => s.a.nz === -1 && s.b.nz === -1)).toBe(true);
    }
  });
  it('výška koruny sleduje sklon jen uvnitř půdorysu', () => {
    const tri: Parameters<typeof crownY>[0] = [[0, 2, 0], [4, 6, 0], [0, 2, 2]];
    expect(crownY(tri, 1, 1)).toBe(3);
    expect(crownY(tri, 3, 1)).toBeUndefined();
  });

  it('při streamování drží korunu, lampy a kolize ve stejné dlaždici jako dávku', () => {
    const world = {
      base: { water: [{ id: 19221, p: [-700,510,-601,510,-601,650,-700,650] }] },
      onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[],
    };
    const scene = new Scene(), collision = {
      terrain: { heightAt: () => 1, drawnHeightAt: () => 7, waterLevelAt: () => 2 }, bridges: { deckAt: () => null }, groundAt: () => ({ y: 7 }),
      raisedRoadAt: () => -Infinity, onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: vi.fn(), removeTile: vi.fn(), newCrowns: new Set<string>(), crownAt: undefined as Collision['crownAt'],
    }, lamps = { addFixed: vi.fn(), removeChunk: vi.fn() };
    const system = new Embankments(world as unknown as WorldStream, scene, collision as unknown as Collision, lamps as unknown as StreetLamps, new GameTime(), { tiles: quayTiles({ p: Float32Array.from(world.base.water[0].p) }), crown: () => 7, street: () => -Infinity });
    const tile = { key: '-2,1' } as LoadedTile;
    world.onTileLoaded[0](tile);
    expect(system.group.children).toHaveLength(1);
    expect(collision.crownAt!(-599,590,7)).toBeCloseTo(7.08);
    expect(collision.crownAt!(-599,590,2)).toBeUndefined();
    expect(lamps.addFixed.mock.calls[0][1].length).toBeGreaterThan(1);
    expect(collision.addSegs.mock.calls[0][1][0].base).toBeCloseTo(1.4);
    system.update(new Vector3(1000,0,1000)); expect(system.group.children[0].visible).toBe(false);
    world.onTileUnloaded[0](tile);
    expect(system.group.children).toHaveLength(0);
    expect(collision.crownAt!(-599,590,7)).toBeUndefined();
    expect(lamps.removeChunk).toHaveBeenCalledWith('quay:-2,1');
    expect(collision.removeTile).toHaveBeenCalledWith('quay:-2,1');
  });

  it('koruna chybí jen pod lávkou, ne v celém dílu vedle ní', () => {
    const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
    const deckAt = (_x: number, z: number) => (Math.abs(z - 590) < 1.5 ? 7.1 : null);
    const collision = {
      terrain: { heightAt: () => 1, drawnHeightAt: () => 7, waterLevelAt: () => 2 }, bridges: { deckAt }, groundAt: () => ({ y: 7 }),
      raisedRoadAt: () => -Infinity, onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: vi.fn(), removeTile: vi.fn(), newCrowns: new Set<string>(), crownAt: undefined as Collision['crownAt'],
    }, lamps = { addFixed: vi.fn(), removeChunk: vi.fn() };
    new Embankments(world as unknown as WorldStream, new Scene(), collision as unknown as Collision, lamps as unknown as StreetLamps, new GameTime(),
      { tiles: quayTiles({ p: Float32Array.from([-700, 510, -601, 510, -601, 650, -700, 650]) }), crown: () => 7, street: () => -Infinity });
    world.onTileLoaded[0]({ key: '-2,1' } as LoadedTile);
    expect(collision.crownAt!(-599, 590, 7)).toBeUndefined();
    for (const z of [586, 587, 593, 594]) expect(collision.crownAt!(-599, z, 7), `${z}`).toBeCloseTo(7.08, 1);
  });

  preparedTest('sloupky zábradlí jsou úzké i na vnější straně ohybu', 3, function* () {
    const base = decodeBase(readFileSync('public/data/world/base.bin')), data = decodeTerrain(readFileSync('public/data/terrain.bin'));
    yield;
    // Zkouší se jediná dlaždice, výšku u ostatních mostů Prahy počítat nemusí.
    const { bridges } = worldNear(base, { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    const quays = fitQuays(data, base.water, bridges);
    yield;
    const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
    const collision = {
      terrain: { heightAt: () => 1, drawnHeightAt: () => 5, waterLevelAt: () => 0 }, bridges: { deckAt: () => null }, groundAt: () => ({ y: 5 }),
      raisedRoadAt: () => -Infinity, onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: vi.fn(), removeTile: vi.fn(), newCrowns: new Set<string>(),
    };
    const system = new Embankments(world as unknown as WorldStream, new Scene(), collision as unknown as Collision, { addFixed: vi.fn(), removeChunk: vi.fn() } as unknown as StreetLamps, new GameTime(), quays);
    world.onTileLoaded[0]({ key: '0,-2' } as LoadedTile);
    yield;
    const g = (system.group.children[0] as Mesh).geometry, p = g.attributes.position, c = g.attributes.color, iron = new Color(0x42544b);
    let posts = 0, widest = 0;
    for (let i = 0; i < p.count; i += 4) {
      if (Math.abs(c.getX(i) - iron.r) > 1e-4 || Math.abs(c.getY(i) - iron.g) > 1e-4 || Math.abs(p.getY(i + 3) - p.getY(i) - 1.04) > 1e-3) continue;
      posts++; widest = Math.max(widest, Math.hypot(p.getX(i + 1) - p.getX(i), p.getZ(i + 1) - p.getZ(i)));
    }
    expect(posts).toBeGreaterThan(50);
    expect(widest).toBeLessThan(0.08);
  });
});
