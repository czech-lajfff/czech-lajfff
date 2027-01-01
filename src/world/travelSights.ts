import list from '../data/travelSights.json';

/**
 * Velké památky, které jsou od cíle přesunu dobře vidět, i když leží za obvyklou mezí čekání (polohy z fronty
 * `LandmarkQueue`). Seznam generuje `tools/build-travel-sights.ts`; cíl bez záznamu žádné nemá.
 *
 * `origins` = vchody metra, jejichž značka stojí na cíli (po načtení okolí se posouvá): platí pak záznam vchodu.
 * Poloha se porovnává přesně, sousední cíle si záznam nepůjčují.
 */
export function travelSightsAt(x: number, z: number, origins: readonly { readonly x: number; readonly z: number }[] = []): readonly (readonly number[])[] {
  const points = origins.length ? origins : [{ x, z }];
  return list.filter((e) => points.some((p) => Math.hypot(e.x - p.x, e.z - p.z) < 0.1)).flatMap((e) => e.sights);
}
