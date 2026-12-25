// Kde zákazník čeká: na chodníku u mezery mezi zaparkovanými auty, ne uprostřed parkovacího pruhu. Čistá geometrie bez světa.
type Point = { x: number; z: number };

/** ve které vzdálenosti od vyzvednutí smí zákazník čekat (m); vozidlo u něj musí pořád stát v dosahu cíle */
export const PICKUP_SHIFT = 8;
/** dosah cíle „přijeď k zákazníkovi“ (m) */
export const PICKUP_RADIUS = 14;

/**
 * `at` = nabídnuté místo u kraje vozovky, `road` = nejbližší bod osy vozovky, `parked` = středy stojících aut.
 * Hledá od nejbližšího místa podél ulice; `free` ověří, že se tam dá stát (zástavba,
 * vozovka, průjezd tramvaje). Bez mezery zákazník počká na chodníku za auty.
 */
export function waitingSpot(at: Point, road: Point, parked: readonly Point[], free: (p: Point) => boolean): Point | null {
  const dx = at.x - road.x, dz = at.z - road.z, d = Math.hypot(dx, dz);
  if (d < 0.5) return null;
  const nx = dx / d, nz = dz / d;
  const spot = (along: number, out: number): Point => ({ x: at.x + nx * out - nz * along, z: at.z + nz * out + nx * along });
  let behind: Point | null = null;
  for (const out of [2.2, 1.6, 2.8, 3.8, 4.8]) for (let k = 0; k <= PICKUP_SHIFT; k++) for (const along of k ? [k, -k] : [0]) {
    const p = spot(along, out);
    if (!free(p) || parked.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 1.5)) continue;
    behind ??= p;
    // volný průchod od chodníku k vozovce: žádné auto nestojí do 3,4 m od středu mezery v parkovacím pruhu
    const lane = spot(along, 0);
    if (parked.every((c) => Math.hypot(c.x - lane.x, c.z - lane.z) > 3.4)) return p;
  }
  return behind;
}

/** Výška značky cíle (m): zdálky sloup, do 15 m jen nízký kruh, přes který je vidět zákazník i chodník. */
export const markerHeight = (distance: number): number => distance > 15 ? 40 : 0.2;
