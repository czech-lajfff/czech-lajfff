// Chrám svatého Mikuláše na Malé Straně (Kryštof Dientzenhofer 1704–1711, Kilián Ignác Dientzenhofer 1737–1752) a městská
// zvonice (Anselmo Lurago, 1751–1756). Rámec: osa lodi x, průčelí na −x k Malostranskému náměstí, y = 0 je 13,16 m
// (dolní konec náměstí; dlažba před průčelím je o 3,1 m výš). Obrysy z OSM; výšky z fotografií zaměřených podle těchto
// obrysů: vlastní pata i vrchol věží vyšly o 4,5 m níž než dřívějších 79 m, dřík zvonice souhlasí i s modelem IPR.
import type { XZ } from './newTownHallPlan';

/** výšky pater průčelí a bočních stěn */
export const Y = { ground: 3.1, plinth: 4.4, cap: 12.2, frieze: 13.1, mid: 14.4, sill: 15.9, cap2: 22.6, frieze2: 23.6, crown: 24.8, attic: 28.3, rail: 29.6, eave: 27.4, ridge: 38.4, gable: 36.1, top: 39.4, cross: 43 } as const;
/** průčelí v rovině pohledu: u doprava (k jihu), d dopředu (od −x) */
const mirror = (p: XZ[]): XZ[] => [...p, ...p.filter(([u]) => u).map(([u, d]): XZ => [-u, d]).reverse()];
const SIDE: XZ[] = [[-15.5, 14.4], [-15.5, 17.2], [-13.2, 17.2], [-12.9, 16.4], [-11.1, 16.1], [-9.2, 16.4], [-8.9, 17.3], [-7, 17.3]];
/** přízemí: mezi pilíři ustupuje střed za dvojice sloupů */
export const LOWER = mirror([...SIDE, [-7, 15.9], [-3.6, 15.6], [0, 15.5]]);
/** římsa a balustráda nad přízemím: střed se vyklenuje vpřed */
export const MIDDLE = mirror([...SIDE, [-3.9, 18.2], [-2, 18.7], [0, 18.85]]);
/** horní řád: vypouklý střed mezi vydutými bočními poli */
export const UPPER = mirror([...SIDE, [-6.4, 16.9], [-3.3, 17.1], [-1.7, 17.5], [0, 17.65]]);
/** zvlněná koruna: [u, výška] nad bočními poli a nad středem */
export const WAVE: XZ[] = mirror([[-15.5, 24.8], [-13.9, 25], [-12.9, 25.8], [-11.2, 26.5], [-9.5, 25.8], [-8.5, 25], [-7, 24.8], [-5.6, 25.1], [-3.8, 26], [-2, 26.6], [0, 26.8]]);
export const COLUMNS: XZ[] = [[4.7, 17.25], [6.15, 17.05]], COLUMN = 0.56;
export const SIDE_BAY = { u: 11.1, d: 16.2, door: { w: 2.2, top: 7.5 }, low: { w: 1.9, y: 8.7, top: 12.8 }, up: { w: 2, y: 16.1, top: 20.4 } } as const;
export const CENTRE = { door: { w: 2.6, top: 8.6 }, window: { w: 3.1, y: 15.9, top: 24.3 } } as const;
/** štít: těleso, voluty a vázy */
export const GABLE = { half: 6.3, d: 16.7, back: 14.3, volute: [[6.3, 25], [13.6, 25], [13.6, 29], [11.6, 29.3], [9.6, 30.5], [8.1, 32.3], [7.1, 34.4], [6.3, 34.6]] as XZ[], vases: [[5.85, 36.5, 40.2], [4.35, 37.4, 41.3]] as [number, number, number][], arc: [[-6.9, 36.1], [-5.3, 36.6], [-3.6, 37.9], [-1.8, 39], [0, 39.4], [1.8, 39], [3.6, 37.9], [5.3, 36.6], [6.9, 36.1]] as XZ[] };
/** boční stěny: osy oken a pilastry po délce x */
export const NAVE = { z: 15.55, x0: -17.2, x1: 40.9, axes: [-10.6, -6, 2.7, 11.3, 19.9, 28.3, 36.2], piers: [-14.9, -12.9, -8.3, -3.7, -1.7, 7, 15.6, 24.1, 32.3, 39.8], low: { w: 1.6, y: 7.7, top: 10.9 }, up: { w: 1.7, y: 16.4, top: 21.2 } } as const;
/** presbytář: severní strana s kaplí a závěr */
export const CHOIR: XZ[] = [[40.9, 15.55], [41, 7.2], [49.8, 7.1], [49.8, 4], [51.4, 3.9], [51.3, -4.5], [49.6, -4.5], [49.5, -19.9], [28.6, -19.5], [28, -15.3]];
/** spojovací křídlo mezi lodí a bývalým profesním domem (dnes fakulta), pult střechy stoupá k lodi */
export const LINK = { line: [[0.2, -15.4], [0.2, -17.6], [-16, -18.25], [-16, -15.4]] as XZ[], eave: 22, top: 24, window: { x: -16.75, w: 1.2, /** pata, vrchol a vzepětí oblouku podle fotografie */ rows: [[7.6, 11, 0.45], [13.7, 16.1, 0.45], [18.6, 20.2, 0.05]] as [number, number, number][] } } as const;
export const ROOF = { half: 14.2, x0: -14.3, drum: 24, choir: 33.2, end: 49 } as const;
/** kupole: střed křížení, poloměry a výšky */
export const DOME = {
  x: 32.4, z: -1.2, r: 11.15, base: 26, order: 42.4, cornice: 45.6, attic: 48.1, window: { w: 2.1, y: 34.2, top: 41.4 },
  shell: [[11.9, 48.1], [11.35, 48.8], [10.95, 50.1], [10.2, 52.2], [8.9, 54], [7, 55.4], [4.6, 56.4]] as XZ[], dormer: 51.2,
  gallery: 56.4, rail: 57.5, lantern: { r: 3.05, top: 60.7 },
  cap: [[3.7, 61.5], [3, 61.9], [2.35, 63], [2.25, 63.8], [2.65, 64.1], [2.3, 64.6], [1.35, 65.6], [0.7, 66.9], [0.55, 68]] as XZ[], crown: [68.1, 70.2] as XZ, star: 73, starR: 1.05, tip: 74.5,
} as const;
/** malý sanktusník na severní straně presbytáře */
export const FLECHE = { x: 40.2, z: -14.8, r: 1.9, y0: 24, open: 33, y1: 41.5 } as const;

/** Zvonice má vlastní rámec se středem dříku a patou o 1,5 m níž (světová výška 11,66 m). */
export const BELL = {
  body: [[-6.1, -6.1], [-6.1, 4.7], [-4.6, 6.3], [4.6, 6.35], [6.4, 4.5], [6.35, 0.4], [7, -3.7], [4.6, -6.15]] as XZ[],
  /** užší třetí řád pod ochozem */
  upper: [[-4.9, -4.9], [-4.9, 3.6], [-3.6, 4.9], [3.6, 4.9], [4.9, 3.6], [4.9, -3.6], [3.6, -4.9]] as XZ[],
  plinth: 6, first: [14.7, 15.9] as XZ, second: [26.2, 27.4] as XZ, third: [37.8, 39] as XZ, rail: 40.2,
  shaft: 3.45, belt: 42, window: { w: 1.9, y: 43, top: 48.6 }, cornice: [51, 52.2] as XZ, clock: 54.3, clockR: 1.75, brow: 56.6,
  copper: { half: 3, y: 61.2, eave: 61.9 }, spire: [[3.6, 61.9], [2.7, 63], [1.85, 64.8], [1.3, 66.6], [1.15, 67.4]] as XZ[],
  neck: [[1.65, 67.5], [1.55, 67.9], [0.8, 68.6], [0.75, 69.3], [0.9, 69.6], [0.4, 70.4], [0.22, 71.2]] as XZ[], ball: 71.65, star: 74.4, starR: 0.95, tip: 75.4,
} as const;
