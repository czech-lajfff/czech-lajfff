import type { BaseData, TerrainData } from '../data/types';
import { exactCanal, type Canal } from './canal';
import type { Rect } from './groundPaint';
import { waterLevelOf } from './heightfield';
import { deepenLocks, lockSites } from './lockSites';
import { RiverMask, type RiverData } from './river';
import { Terrain } from './Terrain';
import { sinkTrojaDam } from './trojaFootbridges';
import { lockWalls, lowerUnder, sinkWeirHumps, wallCut, weirWalls } from './weirWalls';

/** Terén s vodou, jak ho vidí hra při stavbě mostů: plavební komory, jezy, Čertovka a Troja upraví
 * výškopis `data` na místě. Stejnou přípravu používá generátor pevných zábran parapetů, aby jeho
 * výsledek platil i ve hře. Vstupní `data` už prošla `fitStartTerrain`, `levelStreetGround`
 * a srovnáním břehů Čertovky (`raiseBanks`). */
export function gameTerrain(data: TerrainData, base: BaseData, bbox: Rect, canal: Canal | null,
  heightBefore: (x: number, z: number) => number, river: RiverData | null, anisotropy: number) {
  // Vltava je fyzická (plavání, lodě) a má úseky hladiny mezi jezy (river.json, #31); rybníky a tůně jen
  // vizuální ve vlastní výšce
  const levels = new Map(base.water.map((a) => [a, waterLevelOf(a, data, !river, heightBefore)]));
  const riverMask = new RiverMask(base.water, river, bbox, base.water.filter((a) => levels.get(a) === 0));
  const locks = lockSites(riverMask);
  deepenLocks(data, riverMask, locks);
  const slots = new Set<ArrayLike<number>>(), weirs = weirWalls(base.water, riverMask, slots);
  if (canal) exactCanal(canal, riverMask);
  sinkWeirHumps(data, riverMask, weirs);
  sinkTrojaDam(data, riverMask);
  const dividers = lockWalls(base.water, riverMask, slots, base.bridges, locks);
  lowerUnder(data, dividers);
  weirs.push(...dividers);
  const terrain = new Terrain(data, bbox, riverMask, anisotropy);
  if (canal) terrain.setCanal(canal);
  terrain.setLocks(locks);
  terrain.setWalls(wallCut(riverMask, weirs));
  return { terrain, riverMask, levels, locks, weirs };
}
