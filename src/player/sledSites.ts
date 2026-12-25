// Ruční zákres uvnitř ploch vyznačených Lesy hl. m. Prahy, podle ortofota a DMR.
// Není generovaný z OSM. Souřadnice x, z v metrech; podklady viz docs/visuals/sankovani.md.
export const SLED_SITES = [
  { id: 'petrin', x: -1436, z: 464, yaw: 1.426, ring: [-1441, 462, -1401, 462, -1388, 454, -1345, 449, -1345, 491, -1373, 489, -1383, 486, -1420, 488] },
  { id: 'vitkov', x: 2273, z: -140, yaw: 0.35, ring: [2259, -143, 2277, -142, 2286, -119, 2304, -114, 2307, -105, 2273, -95] },
] as const;
export type SledSite = typeof SLED_SITES[number];

/** Vzdálenost k první hraně plochy v aktuálním směru, i u lomeného obrysu. */
export function sledRoom(ring: readonly number[], x: number, z: number, dx: number, dz: number): number {
  let nearest = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const sx = ring[i] - ring[j], sz = ring[i + 1] - ring[j + 1];
    const det = dx * sz - dz * sx;
    if (Math.abs(det) < 1e-8) continue;
    const ax = ring[j] - x, az = ring[j + 1] - z;
    const u = (ax * dz - az * dx) / det;
    const d = (ax * sz - az * sx) / det;
    if (u >= 0 && u <= 1 && d >= 0) nearest = Math.min(nearest, d);
  }
  return nearest;
}
