import type { BuildingRec } from '../data/types';
import { cutWallGaps } from './wallGaps';

/**
 * Domy, u kterých OSM nemá skutečnou výšku a je doložená jinde. Opraví se hned po dekódování dlaždice
 * i vzdálených bloků (lod.bin), jinak by dům při přepnutí úrovně změnil výšku.
 *
 * 315625887: západní brána Ungeltu z Týnské ulice. OSM ji vede jako samostatný domek vysoký 6,3 m, ve skutečnosti je
 * to část domu 173673236: nad průjezdem má dvě patra, římsu a štít. Fotografie:
 * https://commons.wikimedia.org/wiki/File:Vchod_do_Ungeltu_z_T%C3%BDnsk%C3%A9_ulice.jpg
 * Okap téhož domu je podle 3D modelu IPR Praha 11,5 m nad ulicí (docs/IPR-p1-sever.md, 79759); k němu patří 1,1 m štítu.
 */
const KNOWN: ReadonlyMap<number, Pick<BuildingRec, 'h' | 'roof' | 't'>> = new Map([
  [315625887, { h: 12.6, roof: 'gabled', t: 'residential' }],
]);

export function fitKnownBuildings(buildings: Pick<BuildingRec, 'id' | 'h' | 'roof' | 't' | 'p' | 'whole'>[]): void {
  cutWallGaps(buildings);
  for (const b of buildings) { const known = KNOWN.get(b.id); if (known) Object.assign(b, known); }
}
