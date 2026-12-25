// Mobiliář, který překryje dočasná plocha: dokud plocha stojí, nemá kolizi, potom se kolize vrátí (skutečná lavička a koš z OSM).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FURN } from '../../src/city/furnitureModels';
import { StreetFurniture } from '../../src/city/StreetFurniture';
import type { GameCtx } from '../../src/core/ctx';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { temporarySiteAt } from '../../src/world/temporarySites';
import type { Terrain } from '../../src/world/Terrain';
import type { LoadedTile } from '../../src/world/WorldStream';

const terrain = { bbox: { minX: -600, minZ: -600, maxX: 600, maxZ: 600 }, heightAt: () => 0, isWater: () => false, waterAt: () => false, waterLevelAt: () => -10 } as unknown as Terrain;
const bridges = { walls: [], surfaceAt: () => null, deckAt: () => null, at: () => null } as unknown as Bridges;
const DAY = new Date(2026, 6, 15);

const setup = (furn: Float32Array) => {
  const collision = new Collision(terrain, bridges), tile = { key: '0,-1', data: { furn, roads: [], areas: [] } } as unknown as LoadedTile;
  const time = { date: DAY, onDay: [] as (() => void)[] }, loaded: ((t: LoadedTile) => void)[] = [], unloaded: ((t: LoadedTile) => void)[] = [];
  const furniture = new StreetFurniture({
    scene: new THREE.Scene(), collision, terrain, camera: { position: new THREE.Vector3() }, time,
    world: { base: { passages: [] }, onTileLoaded: loaded, onTileUnloaded: unloaded, forEachTile: () => {} },
  } as unknown as GameCtx);
  const site = { market: false };
  furniture.occupied = (x, z) => !!temporarySiteAt(x, z, 0.3, (kind) => kind === 'market' && site.market);
  furniture.occupiedActive = () => (site.market ? 8 : 0);
  const hit = (i: number) => collision.resolve(furn[i * 4], furn[i * 4 + 1], 0.4, 0).hit;
  return {
    furniture, collision, time, hit,
    /** trh se postaví nebo zmizí a proběhne snímek hry (`false` = hráč je v interiéru) */
    market(on: boolean) { site.market = on; furniture.update(false); },
    load: () => loaded.forEach((f) => f(tile)), unload: () => unloaded.forEach((f) => f(tile)),
  };
};

describe('mobiliář skrytý dočasnou plochou', () => {
  beforeEach(() => {
    const context = { clearRect() {}, fillRect() {}, strokeRect() {}, fillText() {}, measureText: (s: string) => ({ width: s.length * 10 }) };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }), fonts: { add() {} } });
    vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lavička a koš za stánkem trhu ztratí kolizi, jen dokud trh stojí', () => {
    const furn = decodeTile(readFileSync(`public/data/world/${tileFile(0, -1)}`)).furn!, all = Array.from({ length: furn.length / 4 }, (_, i) => i);
    const hidden = all.filter((i) => temporarySiteAt(furn[i * 4], furn[i * 4 + 1], 0.3)), s = setup(furn);
    expect(hidden.map((i) => FURN[furn[i * 4 + 2]]).sort()).toEqual(['bench', 'waste_basket']);
    s.load(); s.market(false);
    const count = s.collision.segmentCount, solid = all.filter(s.hit);
    expect(hidden.every(s.hit)).toBe(true);
    for (let round = 0; round < 2; round++) {
      s.market(true);
      expect(hidden.some(s.hit)).toBe(false);
      // lavička a koš po čtyřech stěnách, ostatní kusy dlaždice drží dál
      expect(s.collision.segmentCount).toBe(count - 8);
      expect(all.filter(s.hit)).toEqual(solid.filter((i) => !hidden.includes(i)));
      s.market(false);
      expect(all.filter(s.hit)).toEqual(solid);
      expect(s.collision.segmentCount).toBe(count);
    }
  });

  it('platí i pro dlaždici načtenou nebo uvolněnou, když trh stojí', () => {
    const furn = decodeTile(readFileSync(`public/data/world/${tileFile(0, -1)}`)).furn!, s = setup(furn), i = Array.from({ length: furn.length / 4 }, (_, k) => k).find((k) => temporarySiteAt(furn[k * 4], furn[k * 4 + 1], 0.3))!;
    s.market(true); s.load();
    expect(s.hit(i)).toBe(false);
    s.market(false);
    expect(s.hit(i)).toBe(true);
    s.market(true); s.unload(); s.market(false);
    expect(s.collision.segmentCount).toBe(0);
  });

  it('sloupek i stolek zahrádky se řídí trhem a zároveň svým vlastním stavem', () => {
    const at = temporarySiteAt(3, -26.9, 0.3)!, x = at.x, z = at.z;
    const s = setup(Float32Array.of(x, z, FURN.indexOf('bollard'), 0, x + 1, z, FURN.indexOf('cafe_table'), 0));
    s.load(); s.market(false);
    expect(s.collision.segmentCount).toBe(8);
    s.market(true);
    expect(s.collision.segmentCount).toBe(0);
    // sezóna zahrádek skončí, když trh stojí: stolek se po něm nevrátí, sloupek ano
    s.time.date = new Date(2026, 11, 1); s.time.onDay.forEach((f) => f());
    s.market(false);
    expect([s.hit(0), s.collision.segmentCount]).toEqual([true, 4]);
    // začátek sezóny za stojícího trhu stolek neukáže
    s.market(true); s.time.date = DAY; s.time.onDay.forEach((f) => f());
    expect(s.collision.segmentCount).toBe(0);
    s.market(false);
    expect(s.collision.segmentCount).toBe(8);
  });
});
