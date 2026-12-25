// npx vite-node tests/dev/parking-obstacles.ts
// Soupis nad dlaždicemi a jejich sousedy. Kolize budov a vody se zde nesimulují.
import { existsSync, readFileSync } from 'node:fs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
import { StreetLamps } from '../../src/city/StreetLamps';
import { lampNeighbourKeys } from '../../src/city/lampLayout';
import { filterParkingTrees, parkingKey, ParkingIndex, TREE_TRUNK_RADIUS } from '../../src/vehicles/parkingObstacles';
import type { Collision } from '../../src/world/Collision';

const regions = [
  { name: 'Praha 1 (centrum)', x0: -3, x1: 2, z0: -2, z1: 2 },
  { name: 'Praha 2 (Vinohrady a Nové Město)', x0: 0, x1: 4, z0: 2, z1: 5 },
  { name: 'Praha 3 (Žižkov a východní Vinohrady)', x0: 4, x1: 10, z0: -2, z1: 3 },
];
const selected = new Set<string>();
for (const r of regions) for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) selected.add(`${x},${z}`);
const wanted = new Set([...selected].flatMap(key => [key, ...lampNeighbourKeys(key)]));
const tiles = new Map<string, TileData>();
for (const key of [...wanted].sort()) {
  const [x, z] = key.split(',').map(Number), path = `public/data/world/${tileFile(x, z)}`;
  if (existsSync(path)) tiles.set(key, decodeTile(readFileSync(path)));
}
const base = new Map<string, Float32Array>();
for (const [key, tile] of tiles) {
  const trees = [key, ...lampNeighbourKeys(key)].map(k => tiles.get(k)?.trees).filter((t): t is Float32Array => !!t);
  base.set(key, filterParkingTrees(tile.cars ?? new Float32Array(), trees));
}
const collision = {
  terrain: { isPortalCut: () => false, isWater: () => false, heightAt: () => 0 }, rayDistance: () => Infinity,
  resolve: () => ({ hit: false }), groundAt: () => ({ y: 0 }),
  addVehicleObstacles: () => {}, removeVehicleObstacles: () => {},
} as unknown as Collision;
const exclusions = new Map<string, Set<string>>();
function layout(withParking: boolean) {
  const lamps = new StreetLamps(collision, withParking ? key => base.get(key) : undefined,
    withParking ? (key, slots) => exclusions.set(key, slots) : undefined);
  for (const [key, tile] of tiles) lamps.addChunk(key, tile.roads, tile.areas);
  lamps.pump(Infinity);
  return lamps;
}
const original = layout(false), adjusted = layout(true);
const excluded = new Set([...exclusions.values()].flatMap(s => [...s]));
const active = new Map([...base].map(([key, cars]) => {
  const out: number[] = [];
  for (let i = 0; i + 2 < cars.length; i += 3)
    if (!excluded.has(parkingKey(cars[i], cars[i + 1]))) out.push(cars[i], cars[i + 1], cars[i + 2]);
  return [key, Float32Array.from(out)] as const;
}));
console.log('Dlaždice 500 m; sousedé zahrnuti. Kolize budov a vody nejsou simulovány.');
for (const r of regions) {
  let lampConflicts = 0, treeConflicts = 0, moved = 0, omitted = 0, total = 0;
  for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) {
    const key = `${x},${z}`, tile = tiles.get(key);
    if (!tile) continue;
    const neighbours = [key, ...lampNeighbourKeys(key)];
    const index = new ParkingIndex(neighbours.map(k => active.get(k)));
    const before = original['chunks'].get(key)?.lamps ?? [];
    const after = adjusted['chunks'].get(key)?.lamps ?? [];
    for (let i = 0; i < after.length; i++) {
      const lamp = after[i];
      if (index.conflicts(lamp.x, lamp.z, 0.21).length) lampConflicts++;
      if (before[i] && (before[i].x !== lamp.x || before[i].z !== lamp.z)) moved++;
    }
    for (let i = 0; i + 1 < tile.trees.length; i += 2)
      if (index.conflicts(tile.trees[i], tile.trees[i + 1], TREE_TRUNK_RADIUS).length) treeConflicts++;
    const cars = base.get(key)!;
    total += cars.length / 3;
    omitted += (cars.length - active.get(key)!.length) / 3;
  }
  console.log(`${r.name}: lampy ve stání ${lampConflicts}, stromy ve stání ${treeConflicts}, posunuté lampy ${moved}, vynechaná stání ${omitted}, stání po filtraci stromů ${total}`);
}
