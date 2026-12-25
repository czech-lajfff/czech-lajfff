import type { BuildingRec, LodData } from '../data/types';
import { tileOf } from '../data/worldCodec.mjs';
import type { PlacedBuilding } from './buildingGeometry';
import { isCityWall } from './cityWalls';
import { IPR_LOW_EAVE } from './facade';
import { isChurchBuilding, isHiddenBuilding } from './landmarkRules';

/** Doložená vyřazení: tyto obrysy LOD1 nedostanou, ani kdyby byly vázané. */
export const IPR_LOD_EXCLUDED: ReadonlyMap<number, string> = new Map([
  // #685: Zlatá ulička č. 12 a sousední díly. Krytiny se v LOD1 překrývají se sousedem 1568419071.
  [26426910, 'Zlatá ulička č. 12, překryv krytin 0,049856 m² (#685)'],
  [1568419078, 'Zlatá ulička, díl u č. 12, překryv 0,151325 m² (#685)'],
  [1568419079, 'Zlatá ulička, díl u č. 12, překryv 0,149017 m² se sousedem 1568419071 (#685)'],
  [1568419094, 'východní Nerudova, překryv 0,1000366 m² s 1568419097 v obou LOD'],
]);

/** Všechna ID budov v celém lod.bin, bez ohledu na dlaždici a skrytí. */
export function lodBuildingIds(lod: LodData): Set<number> {
  const ids = new Set<number>();
  for (const tile of lod.tiles) for (const { id } of tile.buildings) ids.add(id);
  return ids;
}

/** Jen pro sestavení LOD1. Doplní každou budovu s osazenou střechou IPR, která
 * v celém lod.bin chybí (plošný práh generátoru), pokud je obrys právě ten,
 * na kterém worker po ověření otisku místní dlaždice osadil obě úrovně střechy. */
export function iprLodAdditions(
  { tx, tz, buildings }: LodData['tiles'][number],
  sources: readonly BuildingRec[],
  roofs: ReadonlyMap<number, PlacedBuilding>,
  lodIds: ReadonlySet<number> | undefined,
) {
  if (!lodIds || !roofs.size) return [];
  const added = [];
  for (const id of [...roofs.keys()].sort((a, b) => a - b)) {
    const placed = roofs.get(id)!;
    if (!placed.iprRoof || lodIds.has(id) || IPR_LOD_EXCLUDED.has(id) || buildings.some(b => b.id === id)) continue;
    const { rec, base, top, iprRoof } = placed;
    const local = sources.filter(b => b.id === id);
    if (local.length !== 1 || local[0] !== rec || rec.minH || rec.holes?.length ||
        isCityWall(rec) || isChurchBuilding(rec) || isHiddenBuilding(rec)) continue;
    if (![base, top, rec.h, iprRoof.eave].every(Number.isFinite) || rec.h <= 0 || top <= base ||
        iprRoof.eave < base + IPR_LOW_EAVE || !iprRoof.near.length || !iprRoof.far.length) continue;
    if (!insideTile(rec.p, tx, tz)) continue;
    added.push({ b: rec, base, tx, tz });
  }
  return added;
}

function insideTile(p: BuildingRec['p'], tx: number, tz: number): boolean {
  if (p.length < 6 || p.length % 2) return false;
  for (let i = 0; i < p.length; i += 2) {
    const [x, z] = tileOf(p[i], p[i + 1]);
    if (x !== tx || z !== tz) return false;
  }
  return true;
}
