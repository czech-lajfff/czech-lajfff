import { toLocal } from '../geo/proj';

// Herní potravní stanoviště, nikoli soupis kolonií. Cílem je oblast Dejvic.
const [rx, rz] = toLocal(50.1038, 14.394);
export const corvidSites = [
  [50.0968, 14.4171], // Letenská pláň
  [50.1074, 14.4120], // louka ve Stromovce
  [50.1278, 14.3650], // pole u Lysolají
].map(([lat, lon], i) => {
  const [x, z] = toLocal(lat, lon), distance = Math.hypot(rx - x, rz - z);
  return { x, z, seed: 719 + i, distance, dx: (rx - x) / distance, dz: (rz - z) / distance };
});
export const CORVID_COUNT = 16;

/** Podél trasy jsou rozestupy mezi skupinami větší než průměr viditelnosti.
 * Stačí určit jedinou nejbližší skupinu, nezávisle na délce trasy. */
export function nearestFlock(t: number, projected: number, seed: number) {
  const spacing = 420, first = (t * 8 + seed * 13) % spacing;
  return first + spacing * Math.round((projected - first) / spacing);
}
