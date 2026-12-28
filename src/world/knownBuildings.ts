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
 *
 * 1132256433: denní centrum pod magistrálou U Bulhara. OSM má dvě podlaží (`building:levels=2`), hra z toho kreslí
 * 7,6 m a dům by stál přes vozovku. Ve skutečnosti má dvě podlaží; nižší je jen proto, že mostovka v modelu sedí
 * nízko. Výška 3,4 m s plochou střechou nechá střechu pod nejnižším podhledem, vydaná data v public/ se nemění.
 *
 * 7645354: Profesní dům vlevo od průčelí sv. Mikuláše na Malostranském náměstí. OSM má béžovou omítku a o 2,5 m
 * vyšší hřeben. Hřeben je podle 3D modelu IPR Praha (datový podklad © IPR Praha, CC BY 4.0, budova 75652) v kótě
 * 230,8 m, nejvyšší terén pod obrysem v 203,3 m. Bílá omítka a tmavě červená krytina podle fotografie:
 * https://commons.wikimedia.org/wiki/File:Prag_St.Nikolaus_Kleinseite.jpg
 */
const KNOWN: ReadonlyMap<number, Pick<BuildingRec, 'h' | 'roof' | 't' | 'c' | 'rc'>> = new Map<number, Pick<BuildingRec, 'h' | 'roof' | 't' | 'c' | 'rc'>>([
  [315625887, { h: 12.6, roof: 'gabled', t: 'residential' }],
  [1132256433, { h: 3.4, roof: 'flat', t: 'civic' }],
  [7645354, { h: 27.5, roof: 'gabled', t: 'university', c: '#e9e6de', rc: '#8e3a2b' }],
]);

export function fitKnownBuildings(buildings: Pick<BuildingRec, 'id' | 'h' | 'roof' | 't' | 'c' | 'rc' | 'p' | 'whole'>[]): void {
  cutWallGaps(buildings);
  for (const b of buildings) { const known = KNOWN.get(b.id); if (known) Object.assign(b, known); }
}
