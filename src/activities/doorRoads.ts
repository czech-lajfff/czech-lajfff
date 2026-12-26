import type { LoadedTile } from '../world/WorldStream';

/** silnice s vozovkou pro auta */
const CAR_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'service_minor', 'busway'].flatMap(t => [t, `${t}_link`]));

/** Vede lomená čára do vzdálenosti r od bodu? Stačí obálky úseků. */
const nearLine = (p: ArrayLike<number>, { x, z }: { x: number; z: number }, r: number): boolean => {
  for (let i = 2; i < p.length; i += 2) {
    if (Math.min(p[i - 2], p[i]) < x + r && Math.max(p[i - 2], p[i]) > x - r && Math.min(p[i - 1], p[i + 1]) < z + r && Math.max(p[i - 1], p[i + 1]) > z - r) return true;
  }
  return false;
};

export function roadsNearDoor(tiles: readonly LoadedTile[], at: { x: number; z: number }, reach: number): LoadedTile['data']['roads'] {
  return tiles.flatMap(t => t.data.roads.filter(r => CAR_ROADS.has(r.t) && !r.tunnel && !r.bridge && nearLine(r.p, at, reach + r.w / 2)));
}
