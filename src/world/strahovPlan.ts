// Strahovský klášter: rozměry společné pro nízkou až vysokou úroveň a Ultra. Hmota křídel a střech je z modelu IPR Praha (strahovMass.ts),
// průčelí a věže podle fotografií z docs/ultra-pamatky-2.md. Osa x míří k apsidě, z na jih, y = 0 je 104,78 m nad počátkem mapy.
import type { XZ } from './nationalTheatrePlan';

/** patky zvonic: střed, poloviční šířka dříku a výšky (m) */
export const TOWERS_AT: XZ[] = [[-2.05, -43.4], [-1.75, -15.15]];
export const TOWER = { half: 4.35, foot: 13, cornice: 29.4, crest: 31, base: 22.4, /** báň [poloměr ploch, výška] */ bulb: [[4.1, 30.2], [3.55, 30.8], [3.7, 31.4], [4.3, 32.8], [4.45, 33.8], [4.2, 34.1], [2.5, 35.2], [1.95, 36.6], [1.85, 37.4], [2.25, 37.7], [1.5, 37.85]] as XZ[],
  lantern: [1.5, 37.8, 41.9], cap: [[1.5, 41.85], [2.1, 42.05], [2.1, 42.3], [1.45, 42.8], [1.35, 43.2], [1.75, 44.2], [1.8, 44.8], [1.1, 45.4], [0.55, 46.4], [0.42, 47.2], [0.7, 48.2], [0.62, 49], [0.24, 50], [0.12, 51.6]] as XZ[], ball: 52.1, tip: 56.6 };
/** sanktusník na hřebeni hlavní lodi */
export const FLECHE = { x: -12, z: -29.2, base: 22.6, lantern: [0.72, 26.2, 28.4] as [number, number, number], bulb: [[1.15, 25], [1.25, 25.4], [0.95, 26.2]] as XZ[], cap: [[1.05, 28.4], [1.1, 28.7], [0.75, 29], [1.05, 29.8], [1, 30.2], [0.35, 31], [0.28, 31.6], [0.4, 32], [0.1, 32.8]] as XZ[], ball: 33.1, tip: 33.6 };
/** severní kaple s bání a lucernou */
export const CHAPEL = { x: -29.4, z: -44.65, dome: [[3.55, 12.3], [3.1, 14.3], [2.9, 15.4], [2.2, 16.6], [1.3, 17.3]] as XZ[], lantern: [1.05, 17.2, 19.6] as [number, number, number], cap: [[1.35, 19.6], [1.2, 20], [0.75, 20.7], [0.3, 21.3], [0.16, 21.9]] as XZ[], ball: 22.2, tip: 23.4 };

/** západní průčelí baziliky; souřadnice s = z − axis, lícová rovina x = face */
export const WEST = { face: -54.25, mid: -54.75, axis: -29.35, half: 12.65, inner: 6.3, plinth: 2.3, sill: 5.2, cornice: 12.6, eaves: 13.5, attic: 15.4, apex: 18, wing: 16.7, gable: { half: 3.35, wing: 5.7, cornice: 21, top: 23.4 }, sun: 19.3,
  side: { at: 8.35, w: 2.3, y: 5.2, h: 5.5 }, window: { w: 2.2, y: 10.4, h: 3.5 }, niche: { w: 1.3, y: 7.3, h: 2.8 }, door: { w: 2.35, h: 4.6 }, portal: { half: 2.95, top: 5.9 } };
/** valba střechy hlavní lodi za štítem (IPR ji má svislou, fotografie ukazují za atikou oblohu) */
export const HIP = { x: -47.5, y: 23.5, z: -29 };
/** průčelí knihovny: rohy a výšky; ground je dlažba před vchodem */
export const LIBRARY = { a: [-78.2, -24.3] as XZ, b: [-62.8, -19.1] as XZ, ground: 2, cornice: 14.6, eaves: 16.5, top: 19.6, axes: [3.1, 8.13, 13.1], order: [1.05, 5.45, 10.75, 15.2] };

/** průjezd do zahrad (OSM 388837574): dvě hrany křídla a poloviční světlost */
export const PASSAGE = { from: [17.47, -41.77] as XZ, to: [12.59, -52.39] as XZ, half: 2.05, top: 3.75, inner: [[9, -37.9], [23.4, -44]] as [XZ, XZ], outer: [[28.3, -60.2], [2.4, -47.9]] as [XZ, XZ], innerTop: 8.8, outerTop: 9.2, /** výšky okapu na koncích `inner` a `outer`, okap stoupá */ innerEaves: [8.8, 8.4], outerEaves: [8.4, 9.5] };
/** průsečíky boků průjezdu s oběma líci: [vnitřní levý, vnější levý, vnější pravý, vnitřní pravý] */
export function passage(): XZ[] {
  const { from: f, to: t, half, inner, outer } = PASSAGE, l = Math.hypot(t[0] - f[0], t[1] - f[1]), d: XZ = [(t[0] - f[0]) / l, (t[1] - f[1]) / l], n: XZ = [-d[1], d[0]];
  const hit = ([a, b]: [XZ, XZ], s: number): XZ => { const p: XZ = [f[0] + n[0] * s, f[1] + n[1] * s], e: XZ = [b[0] - a[0], b[1] - a[1]], q = ((a[0] - p[0]) * e[1] - (a[1] - p[1]) * e[0]) / (d[0] * e[1] - d[1] * e[0]); return [p[0] + d[0] * q, p[1] + d[1] * q]; };
  return [hit(inner, -half), hit(outer, -half), hit(outer, half), hit(inner, half)];
}

/** Okna křídel: hrana (líc míří ve směru frame().v, −frame().u, tedy ven), počet os a řady [parapet, šířka, výška]. */
export interface Row { y: number; w: number; h: number; arch?: boolean; skip?: number[] }
export interface Run { a: XZ; b: XZ; n: number; rows: Row[]; from?: number; to?: number; /** patrová římsa */ band?: number[]; /** šambrány v nejvyšší běžné úrovni */ trim?: boolean; pilasters?: boolean; /** členění oken v nejvyšší běžné úrovni */ bars?: boolean }
const s1 = 1.15, h1 = 1.95;
export const RUNS: Run[] = [
  // východní průčelí nad zahradou a třípodlažní pavilon
  { a: [28.3, -60.2], b: [60.5, 4.8], n: 24, bars: true, rows: [{ y: 4.4, w: s1, h: h1 }, { y: -1.7, w: s1, h: h1 }] },
  { a: [60.5, 4.8], b: [77.3, 39.7], n: 14, bars: true, rows: [{ y: 10.1, w: s1, h: h1 }, { y: 4.7, w: s1, h: 2.2 }, { y: -1, w: s1, h: 2.2 }], trim: true, band: [8.5], pilasters: true },
  // jižní průčelí
  { a: [77.3, 39.7], b: [34.4, 39.5], n: 14, bars: true, rows: [{ y: 10.1, w: s1, h: h1 }, { y: 5.4, w: s1, h: 2.2 }, { y: 1.4, w: s1, h: 1.7 }], trim: true, band: [8.7] },
  { a: [34.5, 45.4], b: [5.6, 45.8], n: 9, bars: true, rows: [{ y: 12.6, w: s1, h: h1 }, { y: 7.6, w: s1, h: 2.2 }, { y: 2.6, w: s1, h: 2 }], band: [11] },
  { a: [5.5, 39.7], b: [-34.6, 39.7], n: 13, bars: true, rows: [{ y: 10.4, w: s1, h: h1 }, { y: 5.8, w: s1, h: 2 }] },
  { a: [-34.6, 39.7], b: [-35.7, 59.8], n: 6, bars: true, rows: [{ y: 10.4, w: s1, h: h1 }, { y: 7, w: s1, h: 1.6 }] },
  // severní křídlo nad průjezdem
  { a: [2.4, -47.9], b: [28.3, -60.2], n: 9, bars: true, rows: [{ y: 5.3, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8, skip: [2, 3, 4] }] },
  { a: [23.4, -44], b: [9, -37.9], n: 5, rows: [{ y: 5, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8, skip: [1, 2] }] },
  { a: [37.2, -15.8], b: [23.4, -44], n: 10, rows: [{ y: 5, w: s1, h: h1 }, { y: 0.6, w: s1, h: 1.8 }] },
  { a: [47.2, 6.2], b: [40.7, -8], n: 4, rows: [{ y: 5, w: s1, h: h1 }, { y: 0.6, w: s1, h: 1.8 }] },
  { a: [33.2, 6.7], b: [47.2, 6.2], n: 4, rows: [{ y: 10, w: s1, h: h1 }, { y: 5, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8 }] },
  { a: [34.4, 27.5], b: [33.2, 6.7], n: 6, rows: [{ y: 10, w: s1, h: h1 }, { y: 5, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8 }] },
  { a: [18.1, 27.8], b: [34.4, 27.5], n: 5, rows: [{ y: 10, w: s1, h: h1 }, { y: 5, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8 }] },
  { a: [17.8, -6.3], b: [18.1, 27.8], n: 10, rows: [{ y: 10, w: s1, h: h1 }, { y: 5, w: s1, h: h1 }, { y: 0.9, w: s1, h: 1.8 }] },
  // rajský dvůr: arkády ambitu v přízemí
  { a: [-28.4, -6.2], b: [-28.4, 22.8], n: 8, rows: [{ y: 6.7, w: 1.2, h: h1 }, { y: 1.4, w: 2.1, h: 3.6, arch: true }] },
  { a: [0.6, -5.9], b: [-28.4, -6.2], n: 8, rows: [{ y: 6.7, w: 1.2, h: h1 }, { y: 1.2, w: 2.1, h: 3.6, arch: true }] },
  { a: [0.5, 22.7], b: [0.6, -5.9], n: 8, rows: [{ y: 6.7, w: 1.2, h: h1 }, { y: 1.2, w: 2.1, h: 3.6, arch: true }] },
  { a: [-28.4, 22.8], b: [0.5, 22.7], n: 8, rows: [{ y: 6.7, w: 1.2, h: h1 }, { y: 1.6, w: 2.1, h: 3.4, arch: true }] },
  // knihovní dvůr
  { a: [-45.6, -1.8], b: [-62.9, -2.3], n: 5, rows: [{ y: 9.6, w: s1, h: h1 }, { y: 5.2, w: s1, h: 2 }] },
  { a: [-45.7, 20.5], b: [-45.6, -1.8], n: 6, rows: [{ y: 9.6, w: s1, h: h1 }, { y: 5.2, w: s1, h: 2 }] },
  { a: [-62.9, 20.2], b: [-45.7, 20.5], n: 5, rows: [{ y: 9.6, w: s1, h: h1 }, { y: 5.9, w: s1, h: 1.8 }] },
  // Filozofický sál: vysoká okna do dvora a k západu
  { a: [-62.9, -5.5], b: [-62.9, 20.2], n: 5, trim: true, from: 4, to: 25, rows: [{ y: 11.6, w: 2, h: 6.2, arch: true }, { y: 5.6, w: 1.3, h: 2 }] },
  { a: [-77.7, 28.3], b: [-77.7, -5.4], n: 7, trim: true, rows: [{ y: 11.6, w: 2, h: 6.2, arch: true }, { y: 6.4, w: 1.3, h: 2 }] },
];
/** Okna baziliky: boční lodi, prosvětlení hlavní lodi, kaple a závěr. */
export const CHURCH_WINDOWS: Run[] = [
  { a: [-38.8, -36], b: [5.8, -36.3], n: 4, trim: true, from: 0, to: 21.3, rows: [{ y: 11.6, w: 1.8, h: 3.6, arch: true }] },
  { a: [6.4, -22.6], b: [-38.9, -22.6], n: 6, trim: true, from: 12.8, to: 45.3, rows: [{ y: 11.6, w: 1.8, h: 3.6, arch: true }] },
  { a: [-39.1, -49.7], b: [-17.6, -49.2], n: 4, trim: true, rows: [{ y: 4.4, w: 1.7, h: 4, arch: true }] },
  { a: [-39.4, -41.8], b: [-39.1, -49.7], n: 1, trim: true, rows: [{ y: 5, w: 1.6, h: 3.2, arch: true }] },
  { a: [-54.3, -42.1], b: [-39.4, -41.8], n: 2, trim: true, rows: [{ y: 5.2, w: 2.2, h: 5.5, arch: true }] },
  { a: [-38.8, -16.7], b: [-54, -16.8], n: 1, trim: true, from: 7.2, to: 13.8, rows: [{ y: 5.2, w: 2.2, h: 5.5, arch: true }] },
];
/** závěr: vrcholy polygonu od jihu k severu a vysoká okna */
export const APSE: XZ[] = [[6.4, -22.6], [10.4, -24.9], [11.9, -27.2], [12.2, -29.4], [11.9, -31.6], [11.2, -33.3], [9.1, -35.1], [5.8, -36.3]];
/** oblá kaple u závěru (Panny Marie Pasovské) */
export const ROTUNDA: XZ[] = [[8.1, -11.6], [8.2, -12.5], [10, -13.9], [11.5, -15.9], [11.9, -18.1], [11.2, -20.3], [10.1, -22.1], [8.9, -23.2]];
export const EAVES = { apse: 16.9, rotunda: 10.1 };

/** stěny chybějící ve výřezu modelu IPR nebo otočené dovnitř (rajský dvůr, konec jihozápadního křídla, závěr): hrana zprava doleva při pohledu zvenku a koruna */
export const BARE_WALLS: [XZ, XZ, number, [number, number]][] = [[[-28.4, 22.8], [0.5, 22.7], 10.7, [10.8, 10.6]], [[-45.8, 58.9], [-45.3, 51.2], 13.6, [13.5, 13.9]], [[10.4, -24.9], [6.4, -22.6], 16.9, [16.9, 16.9]]];
/** přístavek u oblé kaple: IPR má jen jeho střechu po x = 17,8; severní a východní stěna [od, do] po její okraj */
export const ANNEX = { top: 5.2, walls: [[[18.75, -13.2], [9.2, -13.3]], [[18.75, -6.3], [18.75, -13.2]], [[17.8, -6.3], [18.75, -6.3]]] as [XZ, XZ][],
  /** střecha mezi přístavkem a prohnutou stěnou vysokého křídla; list IPR tam nechává štěrbinu až 1 m a jeho okraj běží šikmo */ seam: [[8, -5.1], [17.8, -5.1], [17.8, -6.32], [8, -6.41]] as XZ[] };
/**
 * Bosované zdi nádvoří po obou stranách knihovny: líc [od, do] zprava doleva při pohledu z nádvoří, tloušťka a koruna.
 * Levá obaluje zeď OSM 602060585, pravá zakrývá nízký domek 34686226. Dveře jsou v metrech od začátku.
 */
export const FORECOURT: { a: XZ; b: XZ; d: number; top: number; door?: number }[] = [
  { a: [-62.5, -18.55], b: [-53.3, -15.3], d: 1.5, top: 7.3 },
  { a: [-91.4, -27.2], b: [-78, -22.85], d: 0.45, top: 7.5, door: 6.3 },
];
/** půdorys zdi nádvoří */
export function forecourt({ a, b, d }: { a: XZ; b: XZ; d: number }): XZ[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u = (b[0] - a[0]) / l, v = (b[1] - a[1]) / l;
  return [a, b, [b[0] - v * d, b[1] + u * d], [a[0] - v * d, a[1] + u * d]];
}

/** kolizní obrysy a výšky */
export function footprints(): [XZ[], number][] {
  const g = passage();
  return [
    ...FORECOURT.map((w): [XZ[], number] => [forecourt(w), w.top]),
    [[[-54.3, -42.1], [5.8, -42], [5.8, -36.3], [9.1, -35.1], [11.2, -33.3], [12.2, -29.4], [10.4, -24.9], [6.4, -22.6], [6.4, -16.7], [-54, -16.8]], WEST.eaves],
    [[[-39.1, -49.7], [-17.6, -49.2], [-17.6, -41], [-39.1, -41]], 10.7],
    ...TOWERS_AT.map(([x, z]): [XZ[], number] => [[[x - 4.35, z - 4.35], [x + 4.35, z - 4.35], [x + 4.35, z + 4.35], [x - 4.35, z + 4.35]], TOWER.cornice]),
    [[[2.5, -23], [8.9, -23.2], [11.2, -20.3], [11.9, -18.1], [11.5, -15.9], [10, -13.9], [8.1, -11.6], [2.5, -11.6]], EAVES.rotunda],
    [[[7.6, -13.4], [18.9, -13.4], [18.9, -6.2], [7.6, -6.2]], 5.8], // nízký přístavek u oblé kaple
    [[[-55, -15.2], [-33.6, -14.7], [-33.6, -17], [-6, -17], [-6, -12], [8.3, -11.6], [8.2, -6], [-28.4, -6.2], [-28.4, -1.6], [-62.9, -2.3], [-62.9, -10.9], [-54.9, -10.5]], 13.5],
    [[LIBRARY.a, LIBRARY.b, [-62.9, -5.5], [-62.9, 28.6], [-62.5, 32.7], [-77.7, 32.7], [-77.7, -5.4]], LIBRARY.eaves],
    [[[-45.6, -2], [-28.4, -2], [-28.4, 23], [-45.7, 21]], 13.5],
    [[[0.5, -6.2], [17.8, -6.4], [18.1, 28], [0.5, 23]], 13.5],
    [[[-62.9, 20.2], [-28.4, 20.6], [-28.4, 22.8], [0.5, 22.7], [18.1, 27.8], [51.5, 27.4], [51.5, 29.3], [61.3, 29.2], [61.3, 7], [77.3, 39.7], [-45.6, 39.7], [-45.7, 28.9], [-62.4, 28.6]], 13.5],
    [[[33.2, 6.7], [47.2, 6.2], [60.5, 4.8], [62, 8], [56.6, 18.4], [54.1, 19.5], [52.8, 16.7], [50.9, 17.3], [51.5, 28], [34.4, 28]], 13.5],
    [[[-45.6, 39.6], [-34.6, 39.6], [-35.7, 59.8], [-45.8, 58.9]], 13.5],
    [[[5.5, 39.5], [34.4, 39.4], [34.5, 45.4], [5.6, 45.8]], 16.4],
    [[g[1], g[0], [9, -37.9], [2.5, -41.7], [2.4, -47.9]], PASSAGE.outerTop],
    [[g[3], g[2], [28.3, -60.2], [60.5, 4.8], [47.2, 6.2], [40.7, -8], [37.4, -6.7], [33.8, -14.4], [37.2, -15.8], [23.4, -44]], 8.4],
  ];
}

/** Nádrž v rajském dvoře podle OSM 428978218 (`water=reservoir`); obruba zakrývá i okraj vody v textuře země. Výšky jsou odhad. */
export const POND = { outer: [[-22.1, 3], [-7.5, 0.1], [-6.35, 15.2], [-20.8, 15.9]] as XZ[], rim: 0.45, top: 1.05, water: 0.9 };
