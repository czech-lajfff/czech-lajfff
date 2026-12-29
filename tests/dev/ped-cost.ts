// Cena `Pedestrians.update` na snímek bez prohlížeče: skutečný terén, chodníky a trasy, bez budov a kreslení.
// Dav na rovině i ve svahu: npx vite-node tests/dev/ped-cost.ts (porovnání dvou verzí pouštěj střídavě)
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { mulberry32 } from '../../src/core/util';
import { Pedestrians } from '../../src/city/Pedestrians';
import type { GameCtx } from '../../src/core/ctx';
import type { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { buildRoadTile, terrainSurface } from '../../src/roads/roadGeometry';
import { banksOf, raisedOf } from '../../src/world/raisedRoads';
import { footingOf } from '../../src/world/footing';
import { sampleHeight } from '../../src/world/heightfield';
import { streetTops } from '../../src/world/streetLevels';
import { Collision } from '../../src/world/Collision';

const data = (name: string) => readFileSync('public/data/' + name);
const terrain = decodeTerrain(data('terrain.bin'));
const height = (x: number, z: number) => sampleHeight(terrain, x, z);
const top = streetTops(terrain);

for (const [name, px, pz] of [['rovina (Staroměstské nám.)', 0, 0], ['svah (Nerudova)', -1765, -133]] as const) {
  const collision = new Collision({ bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, heightAt: height,
    water: { pool: () => 0, levels: [0] } } as never, { walls: [], deckAt: () => null } as never);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9);
  camera.position.set(px, height(px, pz) + 2, pz); camera.lookAt(px, height(px, pz) + 1.5, pz - 60); camera.updateMatrixWorld();
  const ctx = {
    scene: new THREE.Scene(), camera, settings: { drawDistance: 1400 }, outdoors: true,
    player: { pos: new THREE.Vector3(px, height(px, pz), pz), vel: new THREE.Vector3(), mode: 'none', swimming: false, skating: false },
    input: { uiOpen: false }, terrain: { heightAt: height, streetTop: top, isWater: () => false }, collision,
    world: { manifest: {}, tilesNear: () => [], areas: [] }, transit: { metroStations: [], routes: [] },
    time: { hours: 14, today: { y: 2026, m: 6, d: 16, wd: 2 }, abs: 0 }, wanted: { state: { level: 0 } },
    offerInteraction: () => {}, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const peds = new Pedestrians(ctx, { prepareLook() {}, prepareCostume: () => false } as unknown as PeopleRenderer);
  const inner = peds as unknown as { rnd: () => number; lookRnd: () => number };
  peds.view.write = () => {}; peds.chat.update = () => {}; peds.dogs.update = () => {}; peds.tours.update = () => {};
  peds.dress = { temp: 22 };
  inner.rnd = mulberry32(77); inner.lookRnd = mulberry32(78);
  for (let tx = Math.floor((px - 300) / 500); tx <= Math.floor((px + 300) / 500); tx++)
    for (let tz = Math.floor((pz - 300) / 500); tz <= Math.floor((pz + 300) / 500); tz++) {
      let tile;
      try { tile = decodeTile(data(`world/t_${tx}_${tz}.bin`)); } catch { continue; }
      const key = `${tx}_${tz}`, rect = { minX: tx * 500, maxX: (tx + 1) * 500, minZ: tz * 500, maxZ: (tz + 1) * 500 };
      collision.addTile(key, [], tile.roads);
      const meshes = buildRoadTile({ rect, roads: tile.roads, rails: tile.rails, way: () => undefined, junctions: new Map(), crossings: [], stops: [],
        height: (x: number, z: number) => terrainSurface(terrain, x, z), grid: terrain, platforms: [] });
      collision.setRaisedRoads(key, raisedOf(meshes), rect);
      collision.setFooting(key, footingOf(meshes));
      collision.setBanks(key, banksOf(meshes));
      peds.addChunk(key, tile.roads, tile.areas);
    }
  for (let i = 0; i < 3000 && !peds.prepareArrival(); i++) { /* další dávka */ }
  for (let i = 0; i < 900; i++) peds.update(1 / 60);
  // volání výpočtu výšky a jeho čas: při stejném semínku se počet nemění, ať je stroj vytížený jakkoli
  const own = peds as unknown as { groundY(...a: unknown[]): number };
  const groundY = own.groundY.bind(peds);
  let calls = 0, spent = 0;
  own.groundY = (...a) => { const t = performance.now(); const y = groundY(...a); spent += performance.now() - t; calls++; return y; };
  const times: number[] = [];
  for (let i = 0; i < 3000; i++) {
    const t = performance.now();
    peds.update(1 / 60);
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const far = peds.list.filter((p) => Math.hypot(p.x - px, p.z - pz) >= 12).length;
  console.log(`${name}\t${peds.count}\t${far}\t${times[1500].toFixed(4)}\t${times[2850].toFixed(4)}\tvýšek ${(calls / 3000).toFixed(1)}/snímek\t${(spent / calls * 1000).toFixed(2)} µs`);
}
