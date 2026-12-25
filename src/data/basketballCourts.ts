import data from './basketballCourts.json';

/** Pouze hřiště s výslovným OSM access=yes a basketball jako zvoleným sportem. */
const OPEN_OSM_PITCH_IDS = new Set(data.publicAccess.map(({ osm }) => Number(osm.slice(osm.indexOf('/') + 1))));

export function hasPublicBasketballAccess(osmId: number): boolean {
  return Number.isSafeInteger(osmId) && OPEN_OSM_PITCH_IDS.has(osmId);
}
