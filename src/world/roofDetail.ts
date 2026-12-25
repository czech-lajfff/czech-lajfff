// Detail střech z 3D modelu IPR (#886): kde se kreslí střechy IPR podle nastavení.
// Čistá logika sdílená workerem světa a testy.

/** úrovně nastavení „Detail střech“ */
export const ROOF_DETAILS = ['low', 'medium', 'high'] as const;
export type RoofDetail = (typeof ROOF_DETAILS)[number];

/**
 * Vysoký a střední (výchozí) detail kreslí střechy IPR všude v LOD0 i LOD1
 * (stav před volbou, výchozí obraz se nesmí zhoršit). Nízký jen v LOD0 dlaždic
 * do `near` od hráče (vzdálenost k obdélníku dlaždice, m), jinde náhradní
 * geometrii z OSM. Dlaždice, která střechy IPR už kreslí, o ně přijde až za
 * `keep` (hystereze), aby se na hranici nepřepínaly.
 */
export const LOW_ROOF_RANGE = { near: 250, keep: 400 } as const;

/** vzdálenost bodu od obdélníku dlaždice (0 uvnitř) */
export function tileDistance(tx: number, tz: number, size: number, x: number, z: number): number {
  const dx = Math.max(tx * size - x, 0, x - (tx + 1) * size);
  const dz = Math.max(tz * size - z, 0, z - (tz + 1) * size);
  return Math.hypot(dx, dz);
}

/** LOD0 dlaždice se střechami IPR (`current` = kreslí je už teď) */
export function nearRoofs(level: RoofDetail, dist: number, current = false): boolean {
  if (level !== 'low') return true;
  return dist <= LOW_ROOF_RANGE.near || (current && dist <= LOW_ROOF_RANGE.keep);
}

/** LOD1 blok dlaždice se střechami IPR: všude kromě nízkého detailu */
export function lodRoofs(level: RoofDetail): boolean {
  return level !== 'low';
}

/** Členité domy bez IPR mají v LOD1 střechu po křídlech, jen ve vysokém detailu (vysoká kvalita a Ultra). */
export function lodWings(level: RoofDetail): boolean {
  return level === 'high';
}

/**
 * Rezerva slotu LOD1 nad geometrii, kterou dlaždice dostane hned: aby se při
 * přepnutí na střechy IPR za běhu vešla i plná verze.
 */
export function lodSwapReserve(
  sent: { vertices: number; indices: number },
  full: { vertices: number; indices: number },
  reserve?: { vertices: number; indices: number },
): { vertices: number; indices: number } | undefined {
  const vertices = Math.max(reserve?.vertices ?? 0, full.vertices - sent.vertices);
  const indices = Math.max(reserve?.indices ?? 0, full.indices - sent.indices);
  return vertices > 0 || indices > 0 ? { vertices, indices } : reserve;
}
