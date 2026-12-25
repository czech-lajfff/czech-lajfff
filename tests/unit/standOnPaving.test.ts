// Stojící a sedící lidé, lavičky a psi jsou na nakresleném povrchu, i když dlažba dlaždice přijde až po nich (#1408).
import { PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { dogProfile } from '../../src/city/dogLogic';
import { Dogs } from '../../src/city/dogs';
import { FURN, type FurnKind } from '../../src/city/furnitureModels';
import type { Ped } from '../../src/city/Pedestrians';
import { SeatedPeople } from '../../src/city/SeatedPeople';
import { StreetFurniture } from '../../src/city/StreetFurniture';
import type { GameCtx } from '../../src/core/ctx';
import { PeopleGroup } from '../../src/people/PlacePeople';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { Collision } from '../../src/world/Collision';
import { packFooting } from '../../src/world/footing';

const N = 2000;
/** dlaždice 0,0 s chodníkem 17 cm nad zemí pro x ≥ 10 */
const curb = () => { const cells = new Uint8Array(N * N); for (let j = 0; j < N; j++) cells.fill(17, j * N + 40, (j + 1) * N); return packFooting(0, 0, cells); };
const flatCity = () => new Collision(
  { bbox: { minX: -2000, minZ: -2000, maxX: 2000, maxZ: 2000 }, heightAt: () => 3, water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
const crowd = () => new PeopleRenderer({ capacity: 16 });

describe('lidé a psi na nakreslené dlažbě', () => {
  it('stojící se dorovná, když dlažba přijde až po něm; výška daná zvenku zůstane', () => {
    const c = flatCity(), g = new PeopleGroup(crowd(), () => ({ temp: 15 }), (x, z) => c.feetAt(x, z));
    const waits = g.spawn({ seed: 1, x: 12, z: 50 }), road = g.spawn({ seed: 2, x: 5, z: 50 }), stage = g.spawn({ seed: 3, x: 12, z: 52, y: 4 });
    const walks = g.spawn({ seed: 4, x: 6, z: 54 });
    g.walkTo(walks, 13, 54, 2);
    const boards = g.spawn({ seed: 5, x: 12, z: 56 });
    g.walkTo(boards, 12.5, 56, 2, undefined, undefined, () => 3.4);
    expect(waits.y).toBe(3);
    c.setFooting('0,0', curb());
    for (let k = 0; k < 300; k++) g.update(1 / 60);
    expect(waits.y).toBeCloseTo(3.17);
    expect(road.y).toBe(3);
    expect(stage.y).toBe(4);
    expect(walks.y).toBeCloseTo(3.17);
    expect(boards.y).toBe(3.4); // podlaha vozu nebo lodi
    c.removeTile('0,0');
    for (let k = 0; k < 40; k++) g.update(1 / 60);
    expect(waits.y).toBe(3);
  });

  it('lavička stojí na chodníku a sedící zůstane na jejím sedáku', () => {
    const pen = { clearRect() {}, fillRect() {}, strokeRect() {}, fillText() {}, measureText: (text: string) => ({ width: text.length * 10 }) };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => pen }), fonts: { add() {} } });
    vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
    const c = flatCity(), loaded: ((t: unknown) => void)[] = [], roads: ((t: unknown) => void)[] = [];
    const time = { date: new Date(2026, 5, 15, 15), today: { y: 2026, m: 6, d: 15 }, hours: 15, abs: 5e5, onDay: [] };
    const ctx = {
      scene: new Scene(), collision: c, time, player: { pos: { x: 12, y: 3, z: 50 } }, weather: { windSpeed: 0 }, settings: { streetRange: 1 },
      camera: { position: { x: 12, y: 5, z: 40 } },
      terrain: { heightAt: () => 3, isWater: () => false },
      world: { base: { passages: [] }, onTileLoaded: loaded, onTileRoads: roads, onTileUnloaded: [], forEachTile: () => {}, tilesNear: () => [] },
    } as unknown as GameCtx;
    const furniture = new StreetFurniture(ctx), id = (k: FurnKind) => FURN.indexOf(k);
    const bench = [12, 50, id('bench'), 0], many = Array.from({ length: 12 }, (_, i) => [12, 60 + i * 3, id('bench'), 0]).flat();
    const tile = { key: '0,0', data: { furn: Float32Array.of(...bench, ...many, 5, 50, id('bench'), 0, 12, 54, id('waste_basket'), 0), roads: [], areas: [] } };
    for (const f of loaded) f(tile);
    const ys = () => { const out: Record<string, number> = {}; furniture.forEachNear(12, 50, 200, (kind, x, z, _h, y) => { out[`${kind} ${x},${z}`] = y; }); return out; };
    expect(ys()['bench 12,50']).toBe(3);
    const seated = new SeatedPeople(ctx, furniture, crowd(), () => ({ temp: 22 }));
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
    camera.position.set(12, 5, 40); camera.lookAt(12, 3, 80);
    for (let k = 0; k < 60; k++) seated.update(1 / 60, camera);
    expect(seated.count).toBeGreaterThan(0);
    const before = seated.list.map((p) => p.y);
    c.setFooting('0,0', curb());
    for (const f of roads) f(tile);
    expect(ys()['bench 12,50']).toBeCloseTo(3.17);
    expect(ys()['bench 5,50']).toBe(3);
    expect(ys()['waste_basket 12,54']).toBe(3);
    // koš a kontejnery u ulice mají chodník ve své výšce už od začátku, příchod dlažby jim ho nepřičte podruhé
    const street = { key: '0,1', data: { furn: Float32Array.of(16, 550, id('waste_basket'), 0, 16, 560, id('recycling'), Math.PI / 2, 16, 570, id('bench'), 0), roads: [{ id: 1, t: 'residential', w: 8, p: Float32Array.of(10.5, 500, 10.5, 700) }], areas: [] } };
    for (const f of loaded) f(street);
    const near = () => { const out: Record<string, number> = {}; furniture.forEachNear(16, 560, 30, (kind, _x, _z, _h, y) => { out[kind] = y; }); return out; };
    const first = near();
    expect(first.waste_basket).toBeGreaterThan(3.05); expect(first.recycling).toBeGreaterThan(3.05); expect(first.bench).toBe(3);
    for (const f of roads) f(street);
    expect(near()).toEqual(first);
    const people = [...seated.list];
    for (let k = 0; k < 120; k++) seated.update(1 / 60, camera);
    people.forEach((p, i) => { if (seated.list.includes(p) && p.x > 11) expect(p.y - before[i]).toBeCloseTo(0.17); });
    expect(people.some((p) => seated.list.includes(p) && p.x > 11)).toBe(true);
    vi.unstubAllGlobals();
  });

  it('pes jde po chodníku ve stejné výšce jako majitel', () => {
    const c = flatCity();
    c.setFooting('0,0', curb());
    const dogs = new Dogs({
      scene: new Scene(), time: { today: { y: 2026, m: 6, d: 15 }, hours: 7 }, camera: { position: { x: 12, y: 5, z: 55 } }, settings: { drawDistance: 1400 },
      player: { pos: { x: 12, y: 3, z: 60 } }, collision: c, world: { tilesNear: () => [] },
    } as unknown as GameCtx, () => []);
    const owner = { x: 12, y: c.feetAt(12, 50), z: 50, h: 0, look: { height: 1.75 }, dog: dogProfile(1, 1)!, path: { pts: [12, 0, 12, 90], cum: [0, 90] }, s: 50, dir: 1, vx: 0, vz: 1, pause: 0 } as unknown as Ped;
    const animal = vi.spyOn(dogs.batch, 'animal');
    dogs.update([owner], 1 / 60, 0, 15);
    expect(animal.mock.calls[0][1]).toBeCloseTo(3.17);
  });
});
