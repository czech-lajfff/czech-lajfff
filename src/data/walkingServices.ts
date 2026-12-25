import { toLocal } from '../geo/proj';
import { MISSION_ENTRANCES, selectEntrance } from '../missions/entranceAccess';

export type WalkingServiceKind = 'hospital' | 'groceries' | 'library';
export interface WalkingServiceTarget {
  readonly id: string;
  readonly kind: WalkingServiceKind;
  readonly address: string;
  readonly entry: readonly [x: number, z: number];
  readonly entrySource: 'osm' | 'photo';
  readonly access: 'stepFree' | 'unverified';
  readonly checked: string;
  readonly sources: readonly string[];
}
export type WalkingServiceRecord = (WalkingServiceTarget & { readonly status: 'current' }) | {
  readonly id: string;
  readonly kind: WalkingServiceKind;
  readonly status: 'planned';
  readonly checked: string;
  readonly sources: readonly string[];
};

/** Sdílí ověřený venkovní bod se skutečným prahem mise z #565. */
const uvn = selectEntrance(MISSION_ENTRANCES, 'uvn');

const catalog: readonly WalkingServiceRecord[] = [
  ...(uvn ? [{
    id: 'uvn-visitor', kind: 'hospital', status: 'current', address: 'U Vojenské nemocnice 1200',
    entry: [uvn.x, uvn.z], entrySource: 'osm', access: uvn.state === 'stepFree' ? 'stepFree' : 'unverified', checked: uvn.checked, sources: uvn.sources,
  } as const] : []),
  {
    id: 'petriny-groceries', kind: 'groceries', status: 'current', address: 'Na Petřinách 1945/55',
    entry: toLocal(50.087942, 14.344746), entrySource: 'photo', access: 'unverified', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/node/308724912',
      'https://www.letakyslevy.cz/billa/praha-6/billa-praha-6-na-petrinach-1945-55', 'https://commons.wikimedia.org/wiki/File:Na_Pet%C5%99in%C3%A1ch,_obchon%C3%AD_centrum_Pet%C5%99iny_(01).jpg'],
  },
  {
    id: 'fnkv-visitor', kind: 'hospital', status: 'current', address: 'Šrobárova 1150/50',
    entry: toLocal(50.0762426, 14.4753526), entrySource: 'osm', access: 'unverified', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/node/296802103', 'https://www.fnkv.cz/kontakt.php'],
  },
  {
    id: 'korunni-library', kind: 'library', status: 'current', address: 'Korunní 2160/68',
    entry: toLocal(50.075248, 14.450028), entrySource: 'photo', access: 'stepFree', checked: '2026-12-11',
    sources: ['https://www.openstreetmap.org/way/42733220', 'https://m.mlp.cz/pobocky/korunni/',
      'https://commons.wikimedia.org/wiki/File:Knihovna_Korunn%C3%AD_02.jpg'],
  },
  {
    id: 'fnkv-new-emergency', kind: 'hospital', status: 'planned', checked: '2026-12-11',
    sources: ['https://mzd.gov.cz/wp-content/uploads/2026/05/145.pdf#page=1'],
  },
];

export function currentWalkingServices(records: readonly WalkingServiceRecord[] = catalog) {
  return records.filter(record => record.status === 'current');
}
