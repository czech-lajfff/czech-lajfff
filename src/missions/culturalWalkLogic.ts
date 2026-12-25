import { toLocal } from '../geo/proj';
import type { Point } from './MissionRunner';

// Body jsou na veřejných cestách, nikoli uprostřed oceněných objektů fotopasu.
export const KAMPA_WALK_STOPS = ([
  ['channel', 50.086170, 14.407780, 'https://bezpecnapraha.praha.eu/documents/d/pamatky/pruvodce_industrial_2074938#page=11'],
  ['park', 50.084445, 14.408235, 'https://www.praha1.cz/app/uploads/2018/07/1KampaHistorie.pdf'],
  ['mills', 50.083954, 14.408183, 'https://www.museumkampa.cz/sovovy-mlyny/'],
] as const).map(([id, lat, lon, source]) => {
  const [x, z] = toLocal(lat, lon);
  return { id, x, z, source };
});

const ARRIVAL_RADIUS = 4;
export function advanceCulturalWalk(next: number, pos: Point, onFoot: boolean): number {
  const stop = KAMPA_WALK_STOPS[next];
  return stop && onFoot && Math.hypot(pos.x - stop.x, pos.z - stop.z) <= ARRIVAL_RADIUS ? next + 1 : next;
}
