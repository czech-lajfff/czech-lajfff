import type { WasteAccess } from './wasteAccess';

// Souřadnice hry. Kotvy z OSM neměníme, příjezd je na ose uvedené OSM komunikace.
export const HOLESOVICE_WASTE_DEPOT = { x: 2347.95, z: -1889, way: 4595195 };
export const HOLESOVICE_WASTE_ACCESS: readonly WasteAccess[] = [
  { anchor: { x: 2351.3, z: -1908.8 }, foot: { x: 2349.75, z: -1908.76 }, drive: { x: 2347.5, z: -1908.71 }, way: 4595195 },
  { anchor: { x: 2348.4, z: -2032.1 }, foot: { x: 2346.85, z: -2032.06 }, drive: { x: 2344.55, z: -2032.04 }, way: 89431845 },
  { anchor: { x: 2290.6, z: -2091.3 }, foot: { x: 2291.36, z: -2092.65 }, drive: { x: 2293.66, z: -2096.57 }, way: 871346893 },
];
