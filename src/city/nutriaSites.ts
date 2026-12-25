import { toLocal } from '../geo/proj';

/** Model shoreline sites documented in docs/FAUNA.md (Kampa, an island, and Smíchov embankment). */
const APPROACHES = [
  [50.0846, 14.4091],
  [50.0814, 14.4094],
  [50.071, 14.411],
] as const;

export interface NutriaBankSite {
  x: number;
  z: number;
  /** Inland direction on the x axis; used to offset the sign from the animal. */
  inlandX: -1 | 1;
}

/** Finds the nearest water-to-land edge for each modeled site, shared by nutria and signs. */
export function findNutriaBankSites(isWater: (x: number, z: number) => boolean): NutriaBankSite[] {
  const found: NutriaBankSite[] = [];
  for (const [lat, lon] of APPROACHES) {
    const [cx, z] = toLocal(lat, lon);
    for (let d = 0; d < 100; d++) {
      const candidates = [cx + d, cx - d];
      const x = candidates.find((candidate) =>
        !isWater(candidate, z) && (isWater(candidate + 1, z) || isWater(candidate - 1, z)),
      );
      if (x === undefined) continue;
      const waterEast = isWater(x + 1, z), waterWest = isWater(x - 1, z);
      found.push({ x, z, inlandX: waterEast && !waterWest ? -1 : 1 });
      break;
    }
  }
  return found;
}
