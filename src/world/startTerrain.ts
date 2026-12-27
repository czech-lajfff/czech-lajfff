import { invalidateKosarekSurface } from './kosarekBank';
// Úpravy výškové mřížky před startem: volají se před vytvořením workeru, takže stejnou výšku dostane povrch, kolize i silnice.
// Stejné pořadí používá i tools/build-street-levels.ts, jinak by výšky ulic vyšly z jiné země, než jakou má svět.
import type { BaseData, TerrainData } from '../data/types';
import { fitLetnaPortalTerrain } from '../roads/letnaPortal';
import { levelRailYards } from '../roads/railYards';
import { fitRingUnderpass } from '../roads/ringPortals';
import { fitBrickGateTerrain } from './brickGatePlan';
import { fitQuays, type Quays } from './embankment';
import { fitHlavkuvApproaches } from './hlavkuvProfile';
import { fitSmichovQuayTerrain } from './smichovQuayProfile';
import { STREET_WALLS } from './streetLevels';

/** místa s vlastním profilem (ústí tunelů, předpolí mostu, brána, kolejiště); výšky ulic je nesmí přepsat */
const before = [fitSmichovQuayTerrain, fitBrickGateTerrain], after = [fitHlavkuvApproaches, fitLetnaPortalTerrain, fitRingUnderpass, levelRailYards];

export function fitStartTerrain(terrain: TerrainData, base: Pick<BaseData, 'water' | 'bridges'>, walls: readonly number[] = STREET_WALLS): Quays {
  for (const fit of before) fit(terrain);
  const quays = fitQuays(terrain, base.water, base.bridges, walls);
  for (const fit of after) fit(terrain);
  // Při úpravě břehů už se čte výška, ale mřížka se ještě mění.
  invalidateKosarekSurface(terrain);
  return quays;
}

/** Uzly mřížky, které místa s vlastním profilem posunou. */
export function fittedNodes(terrain: TerrainData): Set<number> {
  const t = { ...terrain, heights: Float32Array.from(terrain.heights) }, nodes = new Set<number>();
  for (const fit of [...before, ...after]) fit(t);
  for (let i = 0; i < t.heights.length; i++) if (Math.abs(t.heights[i] - terrain.heights[i]) > 0.005) nodes.add(i);
  return nodes;
}
