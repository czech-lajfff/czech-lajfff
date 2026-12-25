import { t } from '../i18n';
import type { Waypoint } from '../activities/Activities';

export type EntranceState = 'stepFree' | 'steps' | 'closed' | 'unverified';
export type EntranceSite = 'uvn' | 'tyn';
export interface MissionEntrance {
  site: EntranceSite;
  osm: number;
  building: number;
  x: number;
  z: number;
  state: EntranceState;
  checked: string;
  sources: readonly string[];
}

// Body leží před prahem na venkovní straně doloženého vstupu. Souřadnice z OSM v místních metrech.
export const MISSION_ENTRANCES: readonly MissionEntrance[] = [
  { site: 'uvn', osm: 11244416469, building: 50709239, x: -4202.75, z: -172.3, state: 'stepFree', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/node/11244416469', 'https://www.uvn.cz/cs/informace-pro-pacienty-uvn/informace-pro-handicapovane'] },
  { site: 'uvn', osm: 11428632187, building: 50709239, x: -4244.9, z: -170.1, state: 'unverified', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/node/11428632187'] },
  { site: 'tyn', osm: 315528563, building: 379512802, x: 74.4, z: -16, state: 'steps', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/node/315528563', 'https://presbariery.cz/cz/kultura/kostely/item/9370-kostel-matky-bozi-pred-tynem'] },
];

const rank = { stepFree: 0, steps: 1, unverified: 2 } as const;

/** Uzavřený vstup nemůže být cílem. Při shodě rozhoduje pořadí doložených vstupů v katalogu. */
export function selectEntrance(entrances: readonly MissionEntrance[], site: EntranceSite): MissionEntrance | undefined {
  let best: MissionEntrance | undefined, priority = Infinity;
  for (const entrance of entrances) {
    if (entrance.site !== site || entrance.state === 'closed') continue;
    if (rank[entrance.state] >= priority) continue;
    best = entrance;
    priority = rank[entrance.state];
  }
  return best;
}

export function entranceLabel(site: EntranceSite, state: EntranceState): string {
  const name = t(site === 'tyn' ? 'guide.stop.tyn' : 'entrance.uvn');
  return t('entrance.label', { name, state: t(`entrance.state.${state}`) });
}

/** Pro pěší cíle. Vjezd sanitek je odlišný cíl a dál používá svůj silniční bod. */
export function entranceWaypoint(site: EntranceSite): Waypoint | undefined {
  const entrance = selectEntrance(MISSION_ENTRANCES, site);
  return entrance && { x: entrance.x, z: entrance.z, keep: true, get label() { return entranceLabel(site, entrance.state); } };
}
