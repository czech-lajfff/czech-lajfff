// Vydané kóty střech a jejich použití stejnou funkcí jako ve hře (#1419).
import { readFileSync } from 'node:fs';
import { joinRoofHeights } from '../../src/data/roofHeightsFile.mjs';
import type { BuildingRec, LodBuilding, TerrainData } from '../../src/data/types';
import { sampleHeight } from '../../src/world/heightfield';
import { setCanopyHeights } from '../../src/world/openCanopy';
import { applyRoofHeights, highFoot, type RoofHeights } from '../../src/world/roofHeights';

const json = (file: string) => JSON.parse(readFileSync(`public/data/${file}`, 'utf8')) as unknown;
export const publishedHeights = () => joinRoofHeights(json('building-heights.json'), json('building-heights-links.json'));

export function raise<T extends BuildingRec | LodBuilding>(buildings: T[], terrain: TerrainData, heights: RoofHeights = publishedHeights()): T[] {
  applyRoofHeights(buildings, heights, terrain.waterLevelAsl, (x, z) => sampleHeight(terrain, x, z));
  setCanopyHeights(buildings); // stejné pořadí jako withRoofHeights ve workeru
  return buildings;
}

/** kóta střechy v m n. m., jak ji hra nakreslí */
export const roofAsl = (b: BuildingRec | LodBuilding, terrain: TerrainData): number =>
  highFoot(b.p, (x, z) => sampleHeight(terrain, x, z)) + terrain.waterLevelAsl + b.h;
