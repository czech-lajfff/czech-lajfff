// Státní opera v Praze (Ferdinand Fellner ml., Hermann Helmer, Alfons Wertmüller, 1886–1888): společné rozměry běžného
// i podrobného modelu. Půdorys z OSM, okapy a hřebeny podle 3D modelu IPR Praha, osy a výzdoba z fotografií
// (docs/ultra-pamatky-2.md). Osy modelu: x podél průčelí, z ven k Wilsonově; výšky nad chodníkem před portikem.
export type XZ = [number, number];
export type P3 = [number, number, number];

/** osa průčelí */
export const C = 0.4;
/** pásová římsa nad přízemím, podlaha patra, okap křídel, spodek a vršek kladí, atika rizalitu, okap a pata žaluzií jeviště */
export const Y = { belt: 6.05, piano: 7.1, wing: 15, frieze: 16.4, cornice: 18, attic: 19.6, stage: 20.5, louvre: 19.2, tower: 33 };

/** okno: osa, práh, šířka, výška, záklenek, nadokenní prvek */
export interface Win { x: number; y: number; w: number; h: number; top?: 'arch' | 'oval'; hood?: 'tri' | 'flat' | 'aedicule' | 'rays' | 'frame'; door?: boolean }
export type Kind = 'main' | 'wing' | 'side' | 'stage' | 'plain';
/** stěna od bodu `a` k bodu `b` (zleva doprava při pohledu zvenku), místní x od `a` */
export interface Face { id: string; at: XZ; yaw: number; len: number; y0: number; top: number; kind: Kind; wins: Win[] }
const face = (id: string, a: XZ, b: XZ, top: number, kind: Kind, wins: Win[] = [], y0 = -9): Face => ({ id, at: a, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), len: Math.hypot(b[0] - a[0], b[1] - a[1]), y0, top, kind, wins });
/** bod rámce stěny v rámci budovy */
export const on = (f: { at: XZ; yaw: number }, x: number, z: number): XZ => [f.at[0] + x * Math.cos(f.yaw) + z * Math.sin(f.yaw), f.at[1] - x * Math.sin(f.yaw) + z * Math.cos(f.yaw)];

export const HALF = { risalit: 10.55, wing: 19.25 };
export const FRONT = { wing: 22.1, risalit: 25.6, columns: 27.35, tympanum: 27.75 };
const L = C - HALF.wing, R = C + HALF.wing, l = C - HALF.risalit, r = C + HALF.risalit;
/** rozteč os průčelí a sloupy portiku pod štítem */
export const PITCH = 3.85, COLUMNS = [-7.7, -5.6, -1.87, 1.87, 5.6, 7.7].map((x) => x + C);
export const COLUMN = { base: 8.45, top: Y.frieze, r: 0.45 };

const front = [-1, 0, 1].flatMap((i): Win[] => { const x = HALF.risalit + i * PITCH; return [{ x, y: 0.95, w: 1.95, h: 4, top: 'arch', door: true, hood: 'rays' }, { x, y: 7.2, w: 1.95, h: 4.5, top: 'arch', hood: 'frame', door: true }, { x, y: 13.1, w: 1.05, h: 1.45, top: 'oval', hood: 'frame' }]; });
const wing = (x: number): Win[] => [{ x, y: 1.35, w: 1.65, h: 3.05, top: 'arch', hood: 'rays' }, { x, y: 7.2, w: 1.6, h: 3.1, top: 'arch', hood: 'aedicule' }];
/** boční křídla hlediště: osm os, uprostřed dvojice pod štítem */
const side = Array.from({ length: 8 }, (_, i): Win[] => { const x = 2.1 + i * 3.69; return [{ x, y: 2.85, w: 1.3, h: 2.05, top: 'arch', hood: 'rays' }, { x, y: 7.2, w: 1.4, h: 3, top: 'arch', hood: i === 3 || i === 4 ? 'aedicule' : 'flat' }, { x, y: 12, w: 1.15, h: 1.3 }]; }).flat();
/** řady oken jevištní budovy nad sebou */
export const stageRows = (axes: number[]): Win[] => axes.flatMap((x): Win[] => [{ x, y: 6.3, w: 1.1, h: 2.1, hood: 'tri' }, { x, y: 10.4, w: 1.05, h: 1.25, hood: 'flat' }, { x, y: 13.85, w: 1.05, h: 1.15 }, { x, y: 17.05, w: 0.85, h: 0.65 }]);
const spread = (len: number, n: number): number[] => Array.from({ length: n }, (_, i) => (i + 0.5) / n * len);
/** zadní obrys jevištní budovy od pravého boku k levému */
export const REAR: XZ[] = [[19.2, -15], [19.1, -33.6], [17.9, -36.4], [16.7, -37.8], [11.7, -38.1], [11.7, -40.1], [2.9, -44.6], [-3.1, -44.5], [-11.8, -39.9], [-11.9, -37.9], [-16.1, -37.7], [-18.2, -36.3], [-18.9, -34], [-18.9, -15]];
const rearAxes = [5, 0, 0, 2, 0, 3, 0, 3, 0, 1, 0, 0, 5];
/** zadní osa: rizalit s obloukovým oknem mezi pilastry pod nízkým štítem */
export const BACK = { arch: { w: 2.7, y: 9, h: 1.55 }, half: 2.95, gable: 12.95, apex: 14.35 };
const rear = REAR.slice(1).map((b, i): Face => { const a = REAR[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]); return face(i === 6 ? 'back' : `rear${i}`, a, b, Y.stage, 'stage', i === 6 ? [{ x: len / 2, y: 6.2, w: 1.2, h: 2.1, hood: 'tri' }, { x: len / 2, y: 17.05, w: 0.85, h: 0.65 }] : stageRows(spread(len, rearAxes[i]))); });

export const FACES: Face[] = [
  face('wingL', [L, FRONT.wing], [l, FRONT.wing], Y.wing, 'wing', wing(4.4)),
  face('main', [l, FRONT.risalit], [r, FRONT.risalit], Y.cornice, 'main', front),
  face('wingR', [r, FRONT.wing], [R, FRONT.wing], Y.wing, 'wing', wing(4.3)),
  // boky rizalitu vystupují nad střechy křídel
  face('mainR', [r, FRONT.risalit], [r, 15.7], Y.cornice, 'plain'), face('mainL', [l, 15.7], [l, FRONT.risalit], Y.cornice, 'plain'),
  face('gableR', [R, FRONT.wing], [R, 15], Y.wing, 'wing', wing(3.55)), face('gableL', [L, 15], [L, FRONT.wing], Y.wing, 'wing', wing(3.55)),
  face('sideR', [R, 15], [19.2, -15], Y.wing, 'side', side), face('sideL', [-18.9, -15], [L, 15], Y.wing, 'side', side),
  face('stageFront', [-18.9, -15], [19.2, -15], Y.stage, 'plain', [], 14), ...rear,
];
export const MASS: XZ[] = [[L, FRONT.wing], [L, 15], ...[...REAR].reverse(), [R, 15], [R, FRONT.wing], [r, FRONT.wing], [r, FRONT.risalit], [l, FRONT.risalit], [l, FRONT.wing]];

/** přízemní portikus s terasou: osy sdružených sloupů, krajní dvojice má venku hranolový pilíř */
export const PORCH = { half: 6.95, z: 29.75, line: 29.15, floor: 0.95, y0: 6, y1: Y.piano, rail: 8.1, r: 0.36, columns: [-5.6, -2.35, -1.55, 1.55, 2.35, 5.6].map((x) => x + C), piers: [C - 6.45, C + 6.45] };
/** schodiště: stupně od podesty dolů, vystupují před portikus */
export const STEPS = { half: 6.95, n: 9, rise: 0.16, tread: 0.33, z: 30 };
/** štít portiku: polovina šířky římsy, vrchol, zadní konec střechy */
export const PEDIMENT = { half: 8.85, body: 8.35, y: Y.cornice, apex: 21, z: FRONT.tympanum, back: 24 };
/** bloky atiky s dvojkolími [x, z], socha génia na vrcholu štítu */
export const CHARIOTS: XZ[] = [[C - 9.1, 22.9], [C + 9.1, 22.9]], BLOCK = { w: 2.7, d: 4.6, top: 20.15 }, GENIUS = { x: C, z: 27.1, y: 21.55, h: 3.6 };
/** litinové lampy na terase */
export const LAMPS: XZ[] = [[C - 6.35, 29.4], [C + 6.35, 29.4]];

const T = Y.attic, W = Y.wing, wingRoof = (x0: number, x1: number): P3[][] => [[[x0, W, 22.7], [x1, W, 22.7], [x1, 16.7, 18.7], [x0, 16.7, 18.7]], [[x1, W, 14.8], [x0, W, 14.8], [x0, 16.7, 18.7], [x1, 16.7, 18.7]]];
/** plechové střechy: hlediště, rizalit, křídla průčelí a ploché boky */
export const ROOFS: P3[][] = [
  [[-15.2, 15.3, 15.7], [C, 20.4, 15.7], [C, 20.4, -15], [-15.2, 15.3, -15]], [[C, 20.4, 15.7], [15.3, 15.3, 15.7], [15.3, 15.3, -15], [C, 20.4, -15]],
  [[l, T, 25.3], [C, 21.6, 25.3], [C, 21.6, 15.7], [l, T, 15.7]], [[C, 21.6, 25.3], [r, T, 25.3], [r, T, 15.7], [C, 21.6, 15.7]],
  ...wingRoof(L - 0.4, l), ...wingRoof(r, R + 0.4),
  [[-19.4, W, 15], [-15.2, 15.3, 15], [-15.2, 15.3, -15], [-19.4, W, -15]], [[15.3, 15.3, 15], [19.9, W, 15], [19.9, W, -15], [15.3, 15.3, -15]],
];
/** čelo střechy hlediště nad křídly průčelí */
export const HALL_GABLE: XZ[] = [[-15.2, 14.6], [15.3, 14.6], [15.3, 15.3], [C, 20.4], [-15.2, 15.3]];
/** štíty křídel do boků: střed z, polovina, vrchol */
export const GABLES = [{ x: R, e: 1 }, { x: L, e: -1 }], GABLE = { z: 18.55, half: 3.95, apex: 16.95 };
/** jevištní střecha: mírná valba od žaluzií k provazišti */
export const FLY = { x0: -12, x1: 12, z0: -33.5, z1: -15.1, parapet: 31.4 };
export const STAGE_ROOF: P3[][] = REAR.map((b, i): P3[] => { const a = REAR.at(i - 1)!, k = 0.62, m = (p: XZ): P3 => [p[0] * k, 21.9, -24.5 + (p[1] + 24.5) * k]; return [[a[0], 20.3, a[1]], [b[0], 20.3, b[1]], m(b), m(a)]; });
/** větrací nástavba nad hledištěm */
export const VENT = { x: 0.3, z: -3.1, w: 4, d: 3.6, y0: 19.6, y1: 24, top: 26.6 };
/** krytina lícem ven */
export const up = (p: P3[]): P3[] => { const [a, b, c] = p; return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0 ? [...p].reverse() : p; };
