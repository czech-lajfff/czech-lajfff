import type { RoadRec } from '../data/types';
import ids from '../data/passageIds.json';

// bp ve stávajícím formátu znamená také běžné covered=yes a krátké podchody.
// Jen potvrzené cesty OSM v úrovni ulice otevírají fasádu a vstupují do pěších tras.
const ID = new Set(ids);
// OSM 26. 12. 2026: Dejvická mimo výřez centra, Václavská se svažuje (layer=-1).
// Obě jsou průchozí obchodní pasáže s tunnel=building_passage.
ID.add(50046085);
ID.add(31573711);
// Západní průchod Arcibiskupského paláce. Jen úsek chodníku mezi hranami 13 a 15.
ID.add(170330460);
/**
 * `covered=arcade` v OSM, ale ve skutečnosti chodba za plným průčelím: palác Pachtů z Rájova má do Celetné okna s mřížemi
 * a vstupy jen na koncích domu.
 */
const INDOOR = new Set([429857203]);
/** podloubí s oblouky do ulice (world/arcades.ts) */
export const isArcade = (road: Pick<RoadRec, 'arc'> & { id?: number }): boolean => !!road.arc && !INDOOR.has(road.id ?? 0);
export const isBuildingPassage = (road: RoadRec): boolean => !!road.bp && (ID.has(road.id) && !road.arc || INDOOR.has(road.id));

// OSM vede krytou pasáž Main Pointu jako chodníky, schodiště a spojku.
const MAIN_POINT_WALKS = new Set([410250748, 1388220828, 106901429, 410250746]);
export const isMainPointWalk = (road: RoadRec): boolean => MAIN_POINT_WALKS.has(road.id);
