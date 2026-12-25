// Low-detail okolí Prahy (let, letiště). Shodné s tools/lib/region.mjs.
// Pás kolem herní oblasti (BBOX z tools/lib/proj.mjs) zhruba 40 × 38 km, zahrnuje Letiště Václava Havla (50,10 s. š., 14,26 v. d.).
import { toLocal } from './proj';

export const REGION = { south: 49.915, west: 14.14, north: 50.26, east: 14.70 };
/** velikost buňky výškové mřížky okolí v metrech */
export const REGION_CELL = 50;
/** pixelů textury krajinného pokryvu na stranu */
export const REGION_TEX = 4096;
/** vztažný bod letiště (ARP LKPR, AIP ČR) a nadmořská výška v m */
export const AIRPORT = { lat: 50.1008, lon: 14.26, elevAsl: 380 };

/** obdélník okolí v lokálních metrech */
export function regionRect(): { minX: number; minZ: number; maxX: number; maxZ: number } {
  const [minX, minZ] = toLocal(REGION.north, REGION.west);
  const [maxX, maxZ] = toLocal(REGION.south, REGION.east);
  return { minX, minZ, maxX, maxZ };
}
