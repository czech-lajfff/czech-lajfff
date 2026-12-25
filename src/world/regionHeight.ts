// Napojení výšek low-detail okolí na městský terén (čistá logika, sdílí ji CPU kolize i shader terénu).
// Uvnitř městské mřížky platí městské výšky, v posledních BLEND metrech u jejího okraje se plynule míchají
// s výškami okolí (pipeline je tam už sjednotila, takže nevznikne schod) a venku platí okolí.
import type { TerrainData } from '../data/types';
import { sampleHeight } from './heightfield';
import { smoothstep } from '../core/util';

/** šířka pásu prolnutí u okraje městské mřížky (m), shodná se shaderem v Terrain.ts */
export const REGION_BLEND = 150;


/** váha městského terénu 0..1 (1 = uvnitř, 0 = mimo městskou mřížku) */
export function cityWeight(city: TerrainData, x: number, z: number): number {
  const fx = (x - city.x0) / city.cell, fz = (z - city.z0) / city.cell;
  const e = Math.min(fx, fz, city.nx - 1 - fx, city.nz - 1 - fz) * city.cell;
  return smoothstep(0, REGION_BLEND, e);
}

/** výška terénu: městská mřížka, mimo ni okolí (bez okolí se drží okraj městské mřížky) */
export function blendedHeight(city: TerrainData, region: TerrainData | null, x: number, z: number): number {
  if (!region) return sampleHeight(city, x, z);
  const w = cityWeight(city, x, z);
  if (w >= 1) return sampleHeight(city, x, z);
  const hr = sampleHeight(region, x, z);
  return w <= 0 ? hr : hr + (sampleHeight(city, x, z) - hr) * w;
}
