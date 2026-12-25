// Lampy celého města bez prohlížeče: stejné rozmístění jako ve hře (StreetLamps, budovy, voda, koleje a parkování ze
// skutečných dlaždic). Používá ho `tests/dev/lamp-coverage.ts`, `tests/dev/lamp-jump.ts` a `tests/unit/lampCity.test.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { TramClearance } from '../../src/transit/tramClearance';
import type { TileData, TransitData } from '../../src/data/types';
import { StreetLamps } from '../../src/city/StreetLamps';
import { lampNeighbourKeys } from '../../src/city/lampLayout';
import { filterParkingTrees } from '../../src/vehicles/parkingObstacles';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { markArcades } from '../../src/world/buildingGeometry';
import { CHARLES_LAMPS, CHARLES_STATUES } from '../../src/data/charlesBridge';
import { lampSpots, statueFrames } from '../../src/world/charlesLayout';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { Terrain } from '../../src/world/Terrain';
import { toLocal } from '../../src/geo/proj';

/** Město bez lamp ulic; `make` založí nové prázdné rozmístění nad ním. */
export function cityRig(tramProfile = true): { tiles: Map<string, TileData>; make: () => StreetLamps } {
  const read = (f: string) => readFileSync(`public/data/${f}`);
  const json = (f: string) => JSON.parse(read(f).toString());
  const base = decodeBase(read('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  const collision = new Collision(terrain, bridges, base.passages.filter((r) => !r.arc).map((r) => r.p));
  const tiles = new Map<string, TileData>();
  for (const f of readdirSync('public/data/world').sort()) {
    const m = /^t_(-?\d+)_(-?\d+)\.bin$/.exec(f);
    if (m) tiles.set(`${m[1]},${m[2]}`, decodeTile(read(`world/${f}`)));
  }
  for (const [key, t] of tiles) {
    const infos = t.buildings.map((rec) => {
      let low = Infinity, high = -Infinity;
      for (let i = 0; i < rec.p.length; i += 2) { const y = terrain.heightAt(rec.p[i], rec.p[i + 1]); low = Math.min(low, y); high = Math.max(high, y); }
      return { rec, base: low, top: high + rec.h };
    });
    markArcades(infos as never, t.roads);
    collision.addTile(key, infos as never, t.roads);
  }
  const parking = new Map([...tiles].map(([key, t]) => [key, filterParkingTrees(t.cars ?? new Float32Array(),
    [key, ...lampNeighbourKeys(key)].map((k) => tiles.get(k)?.trees).filter((a): a is Float32Array => !!a))]));
  let tram: TramClearance | null = null;
  if (tramProfile) {
    tram = new TramClearance((json('transit.json') as TransitData).routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape)));
    for (const [key, t] of tiles) tram.addTile(key, t.rails);
  }
  const make = (): StreetLamps => {
    const lamps = new StreetLamps(collision, (key) => parking.get(key), () => {});
    // pevné lucerny jako v Game; na Karlově mostě je staví model památky, tady stačí jejich místa
    const charles = bridges.named.filter((b) => b.name === 'Karlův most');
    lamps.addFixed('charles', lampSpots(charles, CHARLES_LAMPS, statueFrames(charles, CHARLES_STATUES, toLocal), toLocal));
    lamps.addFixed('historic-bridges', bridges.historicLamps);
    lamps.addFixed('manes', bridges.manesLamps);
    lamps.addFixed('palackeho', bridges.palackehoLamps);
    lamps.tramClear = tram;
    return lamps;
  };
  return { tiles, make };
}

export function cityLamps(tramProfile = true): { lamps: StreetLamps; tiles: Map<string, TileData> } {
  const { tiles, make } = cityRig(tramProfile), lamps = make();
  for (const [key, t] of tiles) lamps.addChunk(key, t.roads, t.areas);
  for (let i = 0; lamps.pending && i < 1e6; i++) lamps.pump(1000);
  return { lamps, tiles };
}
