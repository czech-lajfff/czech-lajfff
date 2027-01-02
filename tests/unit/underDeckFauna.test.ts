// Holubi na lávce pod vyšší deskou a pes se sedícími pod mostem berou svou výšku, ne desku nad sebou.
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { dogProfile } from '../../src/city/dogLogic';
import { Dogs } from '../../src/city/dogs';
import { FURN } from '../../src/city/furnitureModels';
import type { Ped } from '../../src/city/Pedestrians';
import { Pigeons } from '../../src/city/pigeons';
import { SeatedPeople } from '../../src/city/SeatedPeople';
import { StreetFurniture } from '../../src/city/StreetFurniture';
import type { GameCtx } from '../../src/core/ctx';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { Collision } from '../../src/world/Collision';

/** rovina ve 3 m a nad ní deska v 8 m, na kterou dotaz s nižší výškou nedosáhne */
const underBridge = () => new Collision(
  { bbox: { minX: -2000, minZ: -2000, maxX: 2000, maxZ: 2000 }, heightAt: () => 3, water: { pool: () => 0, levels: [0] } } as never,
  { walls: [], deckAt: (_x: number, _z: number, _bore?: unknown, _id?: number, hint?: number) => (hint === undefined || hint >= 6.8 ? 8 : null) } as never);

it('holubi na lávce sednou na vlastní desku 10 m, i když cizí leží v 11,5 m', () => {
  const ctx = {
    scene: new Scene(), terrain: { heightAt: () => 0 },
    collision: {
      groundAt: () => ({ y: 11.5, water: false, bridge: true }), feetAt: () => 11.5, inside: () => false, resolve: () => ({ hit: false }),
      bridges: { deckAt: (_x: number, _z: number, _bore?: unknown, id?: number) => (id === 5 ? 10 : 11.5) },
    },
  };
  const pigeons = new Pigeons(ctx as unknown as GameCtx) as unknown as { populate(s: object): { pads: { y: number }[] }[] };
  const birds = pigeons.populate({ x: 2000, z: 2000, seed: 5, count: 5, bridge: true, axis: 0 });
  expect(birds.length).toBeGreaterThan(0);
  for (const bird of birds) for (const pad of bird.pads) expect(pad.y).toBeCloseTo(10.008);
});

it('pes pod mostem jde ve výšce majitele, ne po desce', () => {
  const c = underBridge();
  const dogs = new Dogs({
    scene: new Scene(), time: { today: { y: 2026, m: 6, d: 15 }, hours: 7 }, camera: { position: { x: 12, y: 5, z: 55 } }, settings: { drawDistance: 1400 },
    player: { pos: { x: 12, y: 3, z: 60 } }, collision: c, world: { tilesNear: () => [] },
  } as unknown as GameCtx, () => []);
  const owner = { x: 12, y: 3, z: 50, h: 0, look: { height: 1.75 }, dog: dogProfile(1, 1)!, path: { pts: [12, 0, 12, 90], cum: [0, 90] }, s: 50, dir: 1, vx: 0, vz: 1, pause: 0 } as unknown as Ped;
  const animal = vi.spyOn(dogs.batch, 'animal');
  dogs.update([owner], 1 / 60, 0, 15);
  expect(animal.mock.calls[0][1]).toBeCloseTo(3);
});

it('lavička pod mostem a sedící na ní zůstanou dole', () => {
  const pen = { clearRect() {}, fillRect() {}, strokeRect() {}, fillText() {}, measureText: (text: string) => ({ width: text.length * 10 }) };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => pen }), fonts: { add() {} } });
  vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
  const loaded: ((t: unknown) => void)[] = [];
  const ctx = {
    scene: new Scene(), collision: underBridge(), time: { date: new Date(2026, 5, 15, 15), today: { y: 2026, m: 6, d: 15 }, hours: 15, abs: 5e5, onDay: [] },
    player: { pos: new Vector3(12, 3, 50) }, weather: { windSpeed: 0 }, settings: { streetRange: 1 }, camera: { position: { x: 12, y: 5, z: 40 } },
    terrain: { heightAt: () => 3, isWater: () => false },
    world: { base: { passages: [] }, onTileLoaded: loaded, onTileRoads: [], onTileUnloaded: [], forEachTile: () => {}, tilesNear: () => [] },
  } as unknown as GameCtx;
  const furniture = new StreetFurniture(ctx), bench = FURN.indexOf('bench');
  const furn = Float32Array.from(Array.from({ length: 12 }, (_, i) => [12, 50 + i * 3, bench, 0]).flat());
  for (const f of loaded) f({ key: '0,0', data: { furn, roads: [], areas: [] } });
  const seated = new SeatedPeople(ctx, furniture, new PeopleRenderer({ capacity: 16 }), () => ({ temp: 22 }));
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(12, 5, 40); camera.lookAt(12, 3, 80);
  for (let k = 0; k < 60; k++) seated.update(1 / 60, camera);
  expect(seated.count).toBeGreaterThan(0);
  for (const person of seated.list) expect(person.y).toBeLessThan(4);
  vi.unstubAllGlobals();
});
