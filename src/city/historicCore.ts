import { toLocal } from '../geo/proj';

/** Historic cores where busy street names may be reused elsewhere in the city. */
const HISTORIC_CORE: { c: [number, number]; r: number }[] = [
  { c: [50.0872, 14.4195], r: 780 }, // Old Town
  { c: [50.0878, 14.4034], r: 620 }, // Lesser Town
  { c: [50.0893, 14.3960], r: 560 }, // Hradčany
  { c: [50.0790, 14.4230], r: 900 }, // New Town
  { c: [50.0645, 14.4180], r: 420 }, // Vyšehrad
].map((h) => ({ c: toLocal(h.c[0], h.c[1]) as [number, number], r: h.r }));

export function inHistoricCore(x: number, z: number): boolean {
  for (const h of HISTORIC_CORE) if ((x - h.c[0]) ** 2 + (z - h.c[1]) ** 2 < h.r * h.r) return true;
  return false;
}
