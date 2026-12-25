// Rozměry Leopoldovy a Táborské brány na Vyšehradě, společné běžnému modelu a Ultra. Rámec: +x ven z pevnosti, z podél
// líce, pata = vozovka v průjezdu. Půdorysy jsou z OSM, výšky Táborské brány z modelu budov IPR Praha, svislé členění obou
// bran je odečtené z fotografií. Leopoldova brána v modelu IPR chybí a vnitřní strany bran fotografie neukazují.
import { pointInRing } from '../core/util';
import { outline, type Rampart, type XZ } from './rampart';
export type { XZ };
/** oblouk průjezdu: šířka, výška paty a vrcholu */
export interface Arch { w: number; spring: number; crown: number }

/** Leopoldova brána (před rokem 1670): bosované pilastry, trojdílný průchod a nástavec s volutami, lvy a orlem */
export const LEO = {
  /** poloviční hloubka a šířka tělesa */
  hx: 1.65, hz: 7.25,
  arch: { w: 4.5, spring: 5.1, crown: 6.75 } as Arch,
  /** boční průchody pro pěší: osa, šířka, výška */
  door: { z: 5.05, w: 1.3, h: 3.1 },
  /** pilastry na jedné polovině líce [od, do] */
  pilasters: [[2.35, 4.1], [5.83, 7.25]] as [number, number][],
  plinth: 1, impost: 7.7, frieze: 8.05, architrave: 8.6, cornice: 9.5, deck: 10.2,
  /** nástavec: tloušťka, poloviční šířka, římsa, vrchol, podstavce lvů */
  attic: { t: 1.5, half: 4.05, pilaster: 2.6, eave: 14, top: 14.4, apex: 16.1, lion: [5.05, 6.25] as [number, number], lionTop: 11.25, ball: 3.07 },
  /** vnitřní opěrné zdi z obrysu OSM [x0, z0, x1, z1, tloušťka, výška] */
  retaining: [[-1.6, 6.5, -7.1, 6.5, 1.8, 3.4], [-7.1, 6, -20, 2.3, 0.8, 3], [-1.6, -6.3, -7, -6.3, 0.95, 3.4], [-6.7, -6.7, -6.7, -9.7, 0.7, 3]] as [number, number, number, number, number, number][],
} as const;

/** Táborská brána (1655): omítnuté patro se střílnami, polosloupy a cimbuřím nad kamenným průjezdem */
export const TAB = {
  x0: -7.2, x1: 6.9, hz: 4.75,
  arch: { w: 3.9, spring: 2.45, crown: 4.25 } as Arch,
  /** kamenný líc kolem průjezdu */
  stone: 2.85,
  floor: 5, order: 7.65, cornice: 8.05, gap: 8.55, merlon: 9.75, eave: 7.6, ridge: 11.3, hip: -3.1, ridgeEnd: 2.4,
  columns: [-4.4, -1.05, 1.05, 4.4],
  small: { z: 3.45, y: 6.15, w: 0.55, h: 1.15 }, loop: { z: 2.05, y: 6.15, w: 1.05, h: 1.1 }, blind: { w: 1.45, y: 5.05, h: 2.15 },
  /** mezery cimbuří */
  gaps: [-2.75, -0.95, 0.95, 2.75], gapW: 0.34,
  /** cihlová bašta před bránou vlevo s průchodem pro pěší */
  bastion: { x0: 2.8, x1: 12.6, z0: 4.95, z1: 9.3, top: 5.1, door: { z: 7.3, w: 1.9, h: 2.9 } },
} as const;

/** hradby s náspem na obě strany Leopoldovy brány: kurtina, bok a líc sousedních bastionů */
const LEO_LINE: XZ[] = [[0.4, 7.3], [1.6, 14], [2.4, 43.2], [29.5, 43.4], [38, 70], [42.9, 85.3]], LEO_TOP = [4.4, 4.4, 4.5, 4.7, 4.9], LEO_SWELL = [1.9, 1.9, 1.9, 1.9, 1.9, 0];
export const LEO_RAMPARTS: Rampart[] = [
  { line: LEO_LINE, top: [...LEO_TOP, 3.5], end: [2.1, 2.9, 5.3, 3.6, 4.7, 4.7], foot: -6.5, deep: 13, swell: LEO_SWELL },
  { line: LEO_LINE.map(([x, z]): XZ => [x, -z]).reverse(), top: [1.6, ...[...LEO_TOP].reverse()], end: [3.5, 4, 3.3, 5.2, 2.2, 1.5], foot: -6.5, deep: 13, swell: [...LEO_SWELL].reverse() },
];
/** hradby Táborské brány: vlevo nad baštou s průchodem a za ní, vpravo bok a líc bastionu a čelo u průjezdu */
export const TAB_RAMPARTS: Rampart[] = [
  { line: [[12.6, 4.95], [12.6, 9.3]], top: [5.1, 5.1], end: [5.1, 5.1], foot: -4, deep: 9.7, swell: 1.2, open: true },
  { line: [[12.6, 9.3], [12.8, 15], [19.5, 23], [25, 31.5], [26.9, 41], [28.6, 52], [30.5, 64]], top: [5.1, 5.1, 5, 4.9, 4.8, 4.7, 4.4], end: [0.9, 2.7, 3.4, 3.6, 3.9, 3.8, 2.2], foot: -4, deep: 13, swell: 1.6 },
  { line: [[40, -67], [49.5, -51], [46, -36], [37.5, -24], [15, -18], [9.6, -14], [9.6, -4.9]], top: [3.8, 4.7, 5, 5.2, 5.3, 5.3, 5.3], end: [0.8, 3.1, 3.1, 3, 2.1, -0.2, -0.5], foot: -4, deep: 12, swell: 1.5 },
  { line: [[9.6, -4.9], [9.6, -2.5]], top: [5.3, 5.3], end: [5.3, 5.3], foot: -4, deep: 2.6, swell: 0 },
];
/** Pěšiny OSM, které vedou po náspu (bašty sv. Anežky a sv. Rocha, bastion u Táborské brány): chodci jdou po trávě, ne po
 *  terénu pod ní. Cesta 307950897 vede průchodem v baště pod náspem a mezi ně nepatří. */
export const RAMPART_WALKS: ReadonlySet<number> = new Set([784512320, 784512321, 494921187, 183917802]);
/** vyšlapaná pěšina na trávě v rámci brány, z týchž cest OSM */
export const LEO_WALKS: XZ[][] = [[[-10.4, 51.7], [7.4, 51.6], [23.6, 51.9], [38.9, 96.6]], [[6.4, -64], [12.3, -53.2], [24.2, -53], [35.9, -91.2]]];
export const TAB_WALKS: XZ[][] = [[[21.8, -55.9], [47.1, -49.8], [33.6, -26], [17.8, -28.8]]];
/** Zeď a násep bez náhodné výsadby (souřadnice světa): stromy by z nich trčely jen korunou. */
const BELTS = ([[LEO_RAMPARTS, [30.09, 2707.23], 0.7], [TAB_RAMPARTS, [206.5, 2868.55], 0.3709]] as [Rampart[], XZ, number][]).map(([list, c, a]) => ({ c, cos: Math.cos(a), sin: Math.sin(a), rings: list.map((r) => outline(r, 2.5, Math.min(r.deep, 9)).flat()) }));
export function onGateRampart(wx: number, wz: number): boolean {
  if (wx < -80 || wx > 300 || wz < 2600 || wz > 2960) return false;
  return BELTS.some(({ c, cos, sin, rings }) => { const dx = wx - c[0], dz = wz - c[1], x = dx * cos + dz * sin, z = dz * cos - dx * sin; return rings.some((q) => pointInRing(x, z, q)); });
}
