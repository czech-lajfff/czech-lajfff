// Bazilika svatého Jiří: rozměry společné pro nízkou až vysokou úroveň (stGeorge.ts) a Ultra (ultra/landmarks/stGeorge.ts).
// Osa x od západního portálu k apsidě, z k jihu (do Jiřské), y od DATUM. Půdorysy, okapy a hřebeny jsou z IPR (objekt 70151),
// průčelí je odměřené z fotografií (zdroje v docs/ultra-hrad.md).

/** pata modelu ve výšce světa: dlažba náměstí U Svatého Jiří leží v 70,5, Jiřská u kaple sv. Ludmily v 68,9 */
export const DATUM = 68.9;
/** dlažba před průčelím a před kaplí sv. Jana Nepomuckého nad patou */
export const SQUARE = 1.55, STREET = 0.75;
export type P3 = readonly [number, number, number];

/** hlavní loď: západní a východní konec, okap a hřeben; loď se k východu mírně zužuje a stáčí */
export const NAVE = { x0: -22.4, x1: 20, n0: -3.1, s0: 6.3, n1: -4.4, s1: 4.4, r0: 1.6, r1: 0, eave: 15.4, ridge: 20.3 } as const;
/** věže: střed, rozměry; jižní je širší a stojí až u líce Jiřské */
export const TOWERS_AT = [{ x: 9.4, z: -9, w: 5.9, d: 5.3 }, { x: 10.4, z: 10.7, w: 6.8, d: 6.4 }] as const;
export const TOWER = { eave: 29, stone: 38, top: 40.4 } as const;
/** hlavní apsida a kaple sv. Ludmily s polygonálním závěrem */
export const APSE = { x: 19.9, z: 0, r: 3.5, eave: 11.2, top: 13.4 } as const;
export const LUDMILA = { plan: [[13.8, 11.2], [21.6, 11.2], [23.3, 8.8], [23.3, 6.2], [20.7, 4.3]] as [number, number][], eave: 14.2, ridge: 19.5, z: 7.4 } as const;
/** průčelí: líc, osa portálu, severní a jižní okraj od osy; výšky hlavní římsy, okapu a vrcholu štítu */
export const FRONT = { x: -23.4, z: 1.6, n: -8.2, s: 7.6, half: 4.9, upper: 4.6, side: 11.25, cornice: 13.3, eave: 17.15, top: 20.4 } as const;
/** kaple sv. Jana Nepomuckého u jihozápadního nároží; střed lucerny */
export const CHAPEL = { x0: -23.4, x1: -15.2, z0: 9, z1: 15.4, eave: 10, lantern: { x: -19.1, z: 12.2, y: 13.4, eave: 15.2, top: 17.3 } } as const;
/** zadní díl jižní lodi mezi kaplí a věží a nízký přístavek u věže */
export const AISLE = { z: 8.7, eave: 10, ridge: 11.95 } as const, ANNEX = { x0: 3.2, x1: 7, z1: 13.9 } as const, NORTH = { z0: -7.1, x1: 11.9, eave: 13.4, ridge: 15 } as const;
/** sanktusník za štítem */
export const TURRET = { x: -20.2, z: 1.5, r: 0.8, eave: 22, top: 26 } as const;
/** renesanční portál do Jiřské */
export const SOUTH_DOOR = { x: -1.6, floor: 0.95, column: 7.6, half: 1.95, top: 10.3 } as const;

/** střešní roviny (bez věží, apsidy a kaple sv. Jana); vrcholy v pořadí obvodu */
export const ROOFS: readonly (readonly P3[])[] = [
  // hlavní loď: sever, jih po úžlabí s příčným křídlem, jih nad kaplí sv. Ludmily
  [[-22.4, 15.3, -3.6], [20.2, 15.3, -4.9], [20.2, 20.3, 0], [-22.4, 20.3, 1.6]],
  [[-22.4, 15.3, 6.8], [6.4, 15.3, 6.1], [11.7, 20.3, 0.3], [-22.4, 20.3, 1.6]],
  [[14.5, 16.4, 4.7], [20.2, 16.4, 4.7], [20.2, 20.3, 0], [11.7, 20.3, 0.3]],
  // příčné křídlo k jižní věži a jeho východní valba do úžlabí
  [[11.7, 20.3, 0.3], [11.7, 19.6, 7.5], [14.5, 16.4, 4.7]],
  [[6.4, 15.3, 6.1], [6.4, 15.3, 7.5], [11.7, 19.6, 7.5], [11.7, 20.3, 0.3]],
  // kaple sv. Ludmily: sever, jih a valba závěru
  [[14.5, 16.4, 4.7], [20.2, 16.4, 4.7], [19.6, 19.5, 7.4], [11.7, 19.6, 7.5]],
  [[13.8, 14.1, 11.6], [21.8, 14.1, 11.6], [19.6, 19.5, 7.4], [13.8, 19.5, 7.4]],
  [[21.8, 14.1, 11.6], [23.7, 14.1, 8.95], [19.6, 19.5, 7.4]], [[23.7, 14.1, 8.95], [23.7, 14.1, 6.05], [19.6, 19.5, 7.4]],
  [[23.7, 14.1, 6.05], [20.8, 14.1, 3.95], [19.6, 19.5, 7.4]], [[20.8, 14.1, 3.95], [20.2, 16.4, 4.7], [19.6, 19.5, 7.4]],
  // severní loď s emporou, jižní loď, přístavek u věže
  [[-22.4, 13.3, -7.5], [12.2, 13.3, -7], [12.2, 15, -4.6], [-22.4, 15, -3.1]],
  [[-22.4, 9.9, 9.1], [2.9, 9.9, 9.1], [6.8, 11.95, 5.9], [-22.4, 11.95, 6.3]],
  [[2.9, 9.9, 9.1], [2.9, 9.9, 14.2], [6.8, 11.9, 10.9], [6.8, 11.95, 5.9]], [[2.9, 9.9, 14.2], [7.1, 9.9, 14.2], [7.1, 11.4, 11.8], [6.8, 11.9, 10.9]],
];
