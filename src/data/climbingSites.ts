/**
 * Anonymised climbing-site anchors derived from OpenStreetMap, checked 18 Dec 2026.
 * OSM identifiers and projected coordinates are ODbL 1.0 data; no operator names are retained.
 */
export const STRAHOV_CLIMBING_WALL = {
  osm: 'way/355433954',
  /** Approximate centre of the mapped wall frontage, on the southern face of the building. */
  x: -2162.3,
  z: 742.8,
  /** Reachable approach on the mapped path near the wall. */
  entryOsm: 'way/785663896',
  entryX: -2161.24,
  entryZ: 751.25,
  width: 4.6,
  height: 10,
  overhang: 2.1,
  lit: false,
} as const;

export const SMICHOV_BOULDER_SITE = {
  osm: 'node/2309326372',
  /** Indoor bouldering is mapped at this climbing venue; the point lies inside the building. */
  x: -1165.2518734100515,
  z: 1612.890336164475,
  /** Nearest mapped public footway, used as the generic entrance/return point. */
  entranceOsm: 'way/394436213',
  entryX: -1164.893122591111,
  entryZ: 1603.962335651907,
} as const;
