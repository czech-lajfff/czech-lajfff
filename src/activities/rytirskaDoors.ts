import type { BuildingRec, PoiRec } from '../data/types';

// OSM © přispěvatelé OpenStreetMap, ODbL. Herní obrysy v metrech, pořadí
// od Uhelného trhu. Osy portálů, nikoli zaměřené prahy: docs/RYTIRSKA-VSTUPY.md.
const fronts = new Map([
  [4202172995, {
    kind: 'shop', x: -45.1, z: 385.9, building: 30279218,
    ring: [-36.9, 379.7, -45.7, 388.9, -53.1, 382.3, -44.7, 372.5],
    left: 2, bay: 1,
  }],
  [4209679910, {
    kind: 'cafe', x: -37.8, z: 377.2, building: 30279217,
    ring: [-44.7, 372.5, -37.2, 364.1, -29.3, 371.5, -36.9, 379.7],
    left: 6, bay: 4,
  }],
]);

/** Pouze místo interakce a návratu; rozměry interiéru dál určuje Places.snap. */
export function rytirskaDoor(poi: PoiRec, buildings: readonly BuildingRec[]) {
  const front = fronts.get(poi.id);
  if (!front || poi.k !== front.kind || poi.x !== front.x || poi.z !== front.z) return;
  const matches = buildings.filter(b => b.id === front.building);
  if (matches.length !== 1) return;
  const { p, holes } = matches[0];
  if (holes?.length || p.length !== front.ring.length ||
    !front.ring.every((v, i) => Math.fround(v) === p[i])) return;

  // Oba uložené obrysy vedou po Rytířské zprava doleva.
  const i = front.left;
  const dx = p[i - 2] - p[i], dz = p[i - 1] - p[i + 1];
  const t = (front.bay - .5) / 4, offset = .9 / Math.hypot(dx, dz);
  return { x: p[i] + t * dx - offset * dz, z: p[i + 1] + t * dz + offset * dx };
}
