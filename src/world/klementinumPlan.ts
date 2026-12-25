// Klementinum: společné rozměry běžného i podrobného modelu Astronomické věže a kostela Nejsvětějšího Salvátora. Hmoty a výšky
// podle 3D modelu IPR Praha (list Praha 7-1), členění podle fotografií. Výšky jsou nad patou stavby.
import type { XZ } from './nationalTheatrePlan';

/** obdélník obíhající tak, aby `frame` dával vnější normálu */
export const rect4 = (x0: number, x1: number, z0: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** obdélník se skosenými rohy, stejný směr */
export const chamfer = (x: number, z: number, hw: number, hd: number, c: number): XZ[] => [[x - hw + c, z - hd], [x + hw - c, z - hd], [x + hw, z - hd + c], [x + hw, z + hd - c], [x + hw - c, z + hd], [x - hw + c, z + hd], [x - hw, z + hd - c], [x - hw, z - hd + c]];
/** pravidelný osmiúhelník se stěnami kolmo na osy */
export const octagon = (x: number, z: number, r: number): XZ[] => Array.from({ length: 8 }, (_, i) => { const a = (i + 0.5) * Math.PI / 4; return [x + r * Math.sin(a), z - r * Math.cos(a)]; });

/** Astronomická věž; ochoz ve 172 schodech, tedy asi 36 m, vrchol šípu nad Atlantem asi 55 m */
export const TOWER = {
  x: -0.66, z: 2.55, hw: 4.03, hd: 4.35,
  belt: 23.2, cornice: 32.4, pediment: 34.6, gallery: 35.8, rail: 36.95, eaves: 43.1, atlas: 49, sphere: [52.2, 0.92] as XZ, tip: 55.3,
  /** pozorovatelna: poloviční rozměry a skosení */
  room: [3.65, 3.95, 1.9] as [number, number, number], walk: 1.05,
  /** měděná báň: ustoupí za okap, vyklene se, nahoře zploští a přes přeloženou hranu dojde k patě Atlanta */
  dome: [[1.13, 43.1], [1, 43.3], [1, 44.6], [0.96, 45.7], [0.86, 46.7], [0.68, 47.5], [0.47, 48], [0.49, 48.3], [0.26, 49]] as XZ[],
};

/**
 * Vstupní rizalit koleje do Křižovnické mezi západním křídlem a Salvátorem (relace OSM 3366616): líc od–do v ENU, osa portálu
 * a pilastry od severního konce, průduchy schodiště u kostela a štít. Výšky nad chodníkem podle fotografií, římsa jako u křídla.
 */
export const GATE = {
  a: [-479.3, 130.3] as XZ, b: [-479.85, 138.3] as XZ, axis: 3.5, order: [0.8, 6.2], slit: { x: 7.05, y: [3.1, 5.6, 8.1, 10.6] },
  eaves: 15.6, gable: { half: 2.65, wall: 18.3, apex: 20.9, back: 7 },
};

/** Nejsvětější Salvátor, osa lodi podél x, průčelí na −x */
export const CHURCH = {
  floor: 0.35, eaves: 17.5, ridge: 24.6, west: -15.5, terrace: -10, hip: 2, east: 45,
  nave: [[-15.5, -11.2], [46.7, -11.2], [46.7, -6.5], [49.2, -5.4], [51.2, -1.8], [51.2, 2.1], [48.9, 5], [46.7, 5.8], [46.7, 11.6], [-15.5, 11.6]] as XZ[],
  /** osy opěrných pilastrů jižní strany */
  buttress: [-10.7, -4.6, 1.6, 7.7, 13.9, 20, 26.1, 32.2, 38.4],
  drum: { x: 22.9, z: 0.35, r: 6.63, foot: 21, eaves: 28.7, tip: 34.7, cross: 37.2 },
  towers: [[43.75, -8], [43.95, 8.1]] as XZ[], towerHalf: 3.05, belfry: 24.2, towerTop: 29.8,
  /** věžní helmice: poloměr a výška */
  spire: [[3.15, 29.8], [2.5, 30.2], [2.55, 30.9], [2.95, 31.7], [2.6, 32.5], [1.6, 33.1], [1.25, 33.4], [1.15, 35.9], [1.6, 36.1], [1.1, 36.5], [1.3, 37.1], [0.95, 37.7], [0.4, 38.2], [0.5, 38.5], [0.22, 38.9], [0.06, 42.2]] as XZ[], cross: 44.1,
};
/** průčelí k mostu v rámci čela portiku: s doprava, y nahoru, ven kladně; líc portiku je 3,3 m před lodí */
export const FRONT = {
  x: -18.8, z: 0.08, half: 10.6, depth: 3.3, wall: -3.15,
  arches: [{ s: -7.25, w: 3, spring: 6.55 }, { s: 0, w: 5.8, spring: 6.1 }, { s: 7.25, w: 3, spring: 6.55 }],
  pilasters: [-9.75, -5, -3.65, 3.65, 5, 9.75], pedestal: 1.6, order: 9.15, cornice: 11, parapet: 11.45, rail: 12.7,
  /** štítová stěna: rameno, volutové křídlo, římsa a vrchol štítu */
  shoulder: [8.75, 17.3] as XZ, waist: 5.75, sweep: 20.6, gable: 21.6, gableHalf: 6.1, apex: 24.8, statue: 25.7,
  /** sochy: osa, výška podstavce, zdvih; vepředu na balustrádě, na ramenech a na štítu */
  saints: [[-10, 12.7, 1], [-5.05, 12.7, 1], [-3.6, 12.7, 1], [3.6, 12.7, 1], [5.05, 12.7, 1], [10, 12.7, 1], [-9.4, 17.7, 0], [9.4, 17.7, 0], [-5, 23.1, 0], [-3.6, 23.8, 0], [3.6, 23.8, 0], [5, 23.1, 0]] as [number, number, number][],
};
/** obrys volutového štítu bez vodorovné paty, zleva doprava */
export function gableLine(seg: number): XZ[] {
  const { shoulder: [s1, y1], waist, sweep, gable } = FRONT, side = Array.from({ length: seg + 1 }, (_, i): XZ => { const a = i / seg * Math.PI / 2; return [s1 - (s1 - waist) * Math.sin(a), sweep - (sweep - y1 + 0.35) * Math.cos(a)]; });
  return [...side.map(([s, y]): XZ => [-s, y]), [-waist, gable], [waist, gable], ...[...side].reverse()];
}
