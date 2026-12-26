import { CHARLES_NORTH_TERRACE } from '../data/charlesBridge';

// Půdorys vyhlídky OSM 19439710, nástup 253791778. Horní hrana
// navazuje na dlažbu náměstí, schody na mostovku u západní strany věže.
const [, north, south] = CHARLES_NORTH_TERRACE;
export const terraceWest = (z: number) => north[0] + (south[0] - north[0]) * (z - north[1]) / (south[1] - north[1]);
export const terraceHeight = (x: number) => 3.94 + (x + 550) * 0.065;
export const terraceBack = -549.85;
export const terraceStart = north[1], terraceEnd = 138.5;
export const stairStart = 140.9, stairWidth = 2.1, treadCount = 6;
export const stairX = (z: number) => -555.8 - (z - terraceEnd) * 0.2 / (stairStart - terraceEnd);
export const stairY = (z: number, top: number) => terraceHeight(-555.8) + (top - terraceHeight(-555.8)) * (z - terraceEnd) / (stairStart - terraceEnd);
export function terraceFloor(x: number, z: number, top: number) {
  if (z > terraceEnd && z <= stairStart + 0.2 && Math.abs(x - stairX(z)) <= stairWidth / 2 + 1e-6)
    // Na západě protíná šikmá mostovka schody dřív. Podrážky
    // sledují střed stupně, aby se u kraje nesčítal schod s lemem mostu.
    return stairY(Math.min(z + (stairStart - terraceEnd) / (2 * treadCount), stairStart), top);
  if (x > terraceBack + 1e-6 || z < terraceStart + (x - north[0]) * 2.1 / 9.8 - 1e-6 || z > terraceEnd || x < terraceWest(z) - 1e-6) return null;
  return terraceHeight(x);
}

// Fotografie od vody https://www.prazskebenatky.cz/data/gallery_30/408-pristav-judita.jpg
// Rozpětí a vzepětí jsou odhad podle snímku. Odhad hloubky za obloukem
// končí na líci staré zdi, bez dalšího koryta pod klášterem.
export const archNorth = 123.6, archSouth = 136.6;
export function terraceArch(z: number) {
  const t = (2 * z - archNorth - archSouth) / (archSouth - archNorth);
  return 0.26 + 2.45 * (1 - t * t);
}
