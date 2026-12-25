import { toLocal } from '../../geo/proj';
import type { Terrain } from '../../world/Terrain';

/** WGS84 [šířka, délka]. Pracovní osy pro opakované odečty, ne zaměřené profily povodně. */
type Point = readonly [lat: number, lon: number];
interface FloodSection {
  id: string;
  ends: readonly [Point, Point];
  channel: Point;
  poolId: string;
}

export const FLOOD_SECTIONS = [
  { id: 'kampa', ends: [[50.0859, 14.4048], [50.0872, 14.4171]], channel: [50.086561, 14.411050], poolId: 'staromestsky' },
  { id: 'karlin', ends: [[50.0980, 14.4340], [50.0890, 14.4418]], channel: [50.096515, 14.435287], poolId: 'stvanice' },
  { id: 'liben', ends: [[50.1067, 14.4485], [50.1023, 14.4730]], channel: [50.104566, 14.460382], poolId: 'stvanice' },
  { id: 'holesovice', ends: [[50.1042, 14.4283], [50.1172, 14.4380]], channel: [50.112000, 14.434120], poolId: 'stvanice' },
  { id: 'smichov', ends: [[50.0723, 14.4030], [50.0710, 14.4202]], channel: [50.07160, 14.41226], poolId: 'modrany' },
  { id: 'troja', ends: [[50.1106, 14.4170], [50.1220, 14.4142]], channel: [50.114351, 14.416079], poolId: 'troja' },
] as const satisfies readonly FloodSection[];

/** Klidový bod současné herní řeky. Na souši není hladina, ani když API vrací 0 m (stejně jako u Karlova mostu). */
export function riverReferenceAt(terrain: Pick<Terrain, 'water' | 'waterLevelAt'>, point: Point) {
  const [x, z] = toLocal(...point);
  const label = terrain.water.pool(x, z);
  if (!label) return null;
  return { poolId: terrain.water.pools[label - 1].id, level: terrain.waterLevelAt(x, z) };
}
