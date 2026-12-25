import { toLocal } from '../geo/proj';

export type SummerSurface = 'park' | 'street';

interface SummerConditions {
  month: number; // 0–11, místní kalendář
  elevation: number; // stupně nad obzorem
  temp: number; // teplota vzduchu z počasí, °C
  cloud: number;
  fog: number;
  rain: number;
  snow: number;
  wet: number;
  snowCover: number;
}

// Dvě srovnávaná místa, nikoli rastr NDVI/LST. Rozsah popisku je 15 m od každého bodu.
const park = toLocal(50.0753, 14.41939);
const street = toLocal(50.075635, 14.42326);
const near = (x: number, z: number, [px, pz]: readonly [number, number]) => (x - px) ** 2 + (z - pz) ** 2 <= 15 ** 2;

/** Slovní srovnání letního povrchu při teplém, jasném a suchém počasí. */
export function summerSurfaceAt(x: number, z: number, c: SummerConditions): SummerSurface | null {
  if (c.month < 5 || c.month > 7 || c.elevation < 30 || c.temp < 25 || c.cloud > 0.35 || c.fog > 0.1
    || c.rain > 0.05 || c.snow > 0.05 || c.wet > 0.15 || c.snowCover > 0.05) return null;
  if (near(x, z, park)) return 'park';
  if (near(x, z, street)) return 'street';
  return null;
}
