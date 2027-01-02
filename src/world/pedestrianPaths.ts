import type { RoadRec } from '../data/types';
import { charlesPedestrianPaths } from './charlesTerracePaths';
import type { StairRun } from './charlesLayout';
import { palackehoPedestrianPaths } from './palackehoWalks';

/** Trasy chodců dlaždice se všemi ručními úpravami mostů; totéž musí dostat hra i testy. */
export function pedestrianPaths(key: string, roads: RoadRec[], kampaStairs?: readonly StairRun[]): RoadRec[] {
  return palackehoPedestrianPaths(key, charlesPedestrianPaths(key, roads, kampaStairs));
}
