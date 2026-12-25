import { toLocal } from '../geo/proj';
import type { TKey } from '../i18n';

const at = (lat: number, lon: number): { x: number; z: number } => { const [x, z] = toLocal(lat, lon); return { x, z }; };

/** Typ patří sem: místa kluzišť čte i osázení stromů, rozpis návštěv do něj nepatří. */
export type RinkId = 'wenceslas' | 'letna';

export interface RinkSite {
  title: TKey;
  center: { x: number; z: number };
  /** natočení dlouhé osy od jihu na východ */
  heading: number;
  length: number;
  width: number;
  accent: string;
}

export const RINK_SITES: Record<RinkId, RinkSite> = {
  // Dolní pěší část směrem k Můstku, mimo koleje a kandelábr u Jindřišské; dlouhá osa ve směru náměstí.
  wenceslas: { title: 'rink.title', center: at(50.082577, 14.425821), heading: 0.752, length: 30, width: 12, accent: '#a6323f' },
  // Pár metrů jižně od mapové značky Prahy 7, mimo okraj vozovky a řadu lamp.
  letna: { title: 'rink.letna', center: at(50.09830, 14.4169718), heading: Math.PI / 2, length: 43, width: 20, accent: '#236e87' },
};
