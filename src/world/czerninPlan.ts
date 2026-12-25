// Černínský palác (Francesco Caratti a další, od 1669): společné rozměry běžného i podrobného modelu. Půdorys z OSM, okapy
// a hřebeny podle 3D modelu IPR Praha, osy a členění z fotografií (docs/ultra-pamatky-2.md). Osy modelu: x podél průčelí
// k severu do zahrady, z ven do Loretánského náměstí; výšky nad dlažbou před jižní polovinou průčelí.
export type XZ = [number, number];
export type P3 = [number, number, number];
/** střed obrysu OSM v osách plánu (rámec landmarkRules.TOWERS, posun v modelCenter.ts) */
export const CENTER: XZ = [0.04, 0.44];

/** sokl, vršek bosáže, pásová římsa, pata sloupů, spodek a vršek hlavic, spodek a vršek hlavní římsy */
export const Y = { plinth: 0.85, boss: 5.95, belt: 6.6, base: 7.7, cap: 18.05, abacus: 19.75, cornice: 21.95, eave: 23.3, loggia: 18.95, north: 20.1, garden: -9, low: -0.55 };
/** rozteč os průčelí a polosloupů; os je 29 */
export const PITCH = 4.648, AXES = 29, axis = (i: number): number => (i - (AXES - 1) / 2) * PITCH;
export const COLUMNS = Array.from({ length: AXES + 1 }, (_, i) => (i - AXES / 2) * PITCH);
export const COLUMN = { r: 0.66, z: 8.72 }, PIER = { w: 2.1, z: 9.55 };
/** lícová rovina průčelí, zadní líc předního křídla, poloviční délka */
export const FRONT = 8.5, BACK = -8.7, HALF = 68.9;

/** okno: osa, práh, šířka, výška, nadokenní prvek; `bars` je mříž, `arch` slepý oblouk lodžie kolem okna */
export interface Win { x: number; y: number; w: number; h: number; hood?: 'tri' | 'seg'; bars?: boolean; arch?: boolean; low?: boolean }
export type Kind = 'front' | 'tower' | 'loggia' | 'court' | 'modern';
/** stěna od bodu `a` k bodu `b` (zleva doprava při pohledu zvenku), místní x od `a` */
export interface Face { id: string; at: XZ; yaw: number; len: number; y0: number; top: number; kind: Kind; wins: Win[] }
const face = (id: string, a: XZ, b: XZ, y0: number, top: number, kind: Kind, wins: Win[] = []): Face => ({ id, at: a, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), len: Math.hypot(b[0] - a[0], b[1] - a[1]), y0, top, kind, wins });
/** bod rámce stěny v rámci budovy */
export const on = (f: { at: XZ; yaw: number }, x: number, z: number): XZ => [f.at[0] + x * Math.cos(f.yaw) + z * Math.sin(f.yaw), f.at[1] - x * Math.sin(f.yaw) + z * Math.cos(f.yaw)];

/** boční portály [osa pole] a prostřední portál přes tři pole */
export const SIDE_PORTALS = [8, 20], MAIN_PORTAL = [13, 14, 15];
const other = (h: 'tri' | 'seg'): 'tri' | 'seg' => (h === 'tri' ? 'seg' : 'tri');
/** okna nad přízemím: vysoké patro, druhé patro s opačným frontonem a nízké okno mezi hlavicemi */
const upper = (x: number, w: number, hood: 'tri' | 'seg'): Win[] => [{ x, y: 7.35, w, h: 3, hood }, { x, y: 14.1, w, h: 2.6, hood: other(hood) }, { x, y: 19.35, w: w - 0.1, h: 1.5 }];
const front = Array.from({ length: AXES }, (_, i): Win[] => { const x = axis(i) + HALF; return [...(SIDE_PORTALS.includes(i) || MAIN_PORTAL.includes(i) ? [] : [{ x, y: 1.85, w: 1.35, h: 1.55, bars: true }]), ...upper(x, 1.4, i % 2 ? 'tri' : 'seg')]; }).flat();
/** nárožní rizalit: tři osy, prostřední okna širší; k zahradě ještě dvě nízké řady pod úrovní náměstí */
export const TOWER_AXES = [-5.05, 0, 5.05], TOWER_PILASTERS = [-7.95, -2.75, 2.75, 7.95];
const tower = (len: number, garden: boolean): Win[] => TOWER_AXES.flatMap((e): Win[] => { const x = len / 2 + e, w = e ? 1.4 : 1.9; return [...upper(x, w, e ? 'tri' : 'seg'), { x, y: 1.9, w, h: 1.75, bars: !garden }, ...(garden ? [{ x, y: -3.6, w: w - 0.1, h: 1.45, low: true }, { x, y: -6.8, w: w - 0.1, h: 1.3, low: true }] : [])]; });
/** střed zahradní strany: sedm polí lodžie nad dvěma velkými oblouky */
export const LOGGIA = { n: 7, pitch: 4.25, arch: 1.62, spring: 17.05, rail: 8.05 };
/** dvojice velkých oblouků v přízemí s bočními průchody pod kladím, nika se sochou a vstup v ose */
export const PORTICO = { x: 8.75, half: 5.35, r: 2.55, spring: 1.95, beam: 1.35, column: 3.15, floor: -7.3, depth: 3.6, nicheW: 2.9, niche: [0.1, 5.6] as XZ, doorW: 2.5, door: [-7.3, -2.2] as XZ };
const rows = (len: number, n: number, ys: [number, number][], w = 1.35): Win[] => Array.from({ length: n }, (_, i) => ys.map(([y, h]): Win => ({ x: (i + 0.5) / n * len, y, w, h }))).flat();
const COURT: [number, number][] = [[1.9, 1.7], [7.5, 2.9], [13.7, 2.5]], MODERN: [number, number][] = [[1.4, 1.8], [5.4, 1.9], [9.4, 1.9], [13.4, 1.9]];

export const FACES: Face[] = [
  face('front', [-HALF, FRONT], [HALF, FRONT], -9, Y.cornice, 'front', front),
  face('south', [-HALF, BACK], [-HALF, FRONT], -2, Y.cornice, 'tower', tower(17.2, false)),
  face('northEast', [HALF - 0.2, FRONT], [HALF - 0.2, BACK], Y.garden, Y.cornice, 'tower', tower(17.2, true)),
  face('loggia', [HALF - 0.2, BACK], [HALF - 0.2, -38.5], Y.garden, Y.loggia, 'loggia', Array.from({ length: 7 }, (_, i): Win[] => { const x = 14.9 + (i - 3) * 4.25; return [{ x, y: 8.05, w: 1.4, h: 2.95, hood: i % 2 ? 'tri' : 'seg' }, { x, y: 14.4, w: 1.35, h: 2.75, arch: true }]; }).flat()),
  face('northWest', [68.7, -38.5], [68.7, -55.7], Y.garden, Y.cornice, 'tower', tower(17.2, true)),
  face('towerBack', [68.7, -55.7], [52.2, -55.7], Y.garden, Y.cornice, 'court', rows(16.5, 3, COURT)),
  face('towerWest', [52.2, -55.7], [52.2, -38.5], Y.garden, Y.cornice, 'court', rows(17.2, 1, [[13.9, 2.4]])),
  face('towerEast', [52.2, -38.5], [68.7, -38.5], 18, Y.cornice, 'court'),
  // dvorní stěny: zadní líc předního křídla po částech mezi trakty, obě nádvoří a zadní galerie
  face('backN', [HALF, BACK], [-HALF, BACK], 0, Y.cornice, 'court', [...rows(45, 9, COURT).map((w) => ({ ...w, x: w.x + HALF - 52.3 })), ...rows(26.4, 6, COURT).map((w) => ({ ...w, x: w.x + HALF + 8 })), ...rows(19.2, 4, COURT.slice(1)).map((w) => ({ ...w, x: w.x + HALF + 49.7 }))]),
  face('northIn', [52.5, -38.5], [52.5, BACK], 0, 19.75, 'court', rows(29.8, 6, COURT)),
  face('middleN', [7.2, BACK], [7.2, -26], 0, 13.4, 'court', rows(17.3, 3, COURT.slice(0, 2))),
  face('middleS', [-8, -26], [-8, BACK], 0, 13.4, 'court', rows(17.3, 3, COURT.slice(0, 2))),
  face('southIn', [-34.4, BACK], [-34.4, -38.6], 0, 19.3, 'court', rows(29.9, 6, COURT)),
  face('southOut', [-49.6, -36.2], [-49.6, BACK], -2, 19.3, 'court', rows(27.5, 6, COURT)),
  face('southEnd', [-47.2, -36.2], [-49.6, -36.2], -2, 19.3, 'court'),
  face('gallery', [-34.4, -38.6], [52.5, -38.6], 0, 13.3, 'court', rows(86.9, 18, COURT.slice(0, 2)).filter((w) => w.x < 25 || w.x > 43)),
  face('galleryBack', [52.5, -48.7], [-30.4, -48.7], -9, 13, 'court', rows(82.9, 16, COURT.slice(0, 2)).filter((w) => w.x > 19)),
];
/** kancelářská křídla ze 30. let jen jako obecné hmoty: [x0, x1, z0, z1, výška] */
export const MODERN_BLOCKS: [number, number, number, number, number][] = [[-47.2, -30.4, -92.6, -36.2, 18.6], [-30.4, 29, -73.9, -60, 18.6], [29, 46, -106.2, -60, 15], [34, 44.2, -60, -48.7, 11.7]];
const open = new Set(['1w', '1e', '3n', '3s']);
export const MODERN_FACES: Face[] = MODERN_BLOCKS.flatMap(([x0, x1, z0, z1, h], i) => {
  const wins = (len: number): Win[] => rows(len, Math.round(len / 3.4), MODERN.filter(([y, k]) => y + k < h - 1.2), 1.5);
  return ([['s', [x0, z1], [x1, z1]], ['n', [x1, z0], [x0, z0]], ['e', [x1, z1], [x1, z0]], ['w', [x0, z0], [x0, z1]]] as [string, XZ, XZ][]).filter(([s]) => !open.has(`${i}${s}`)).map(([s, a, b]) => face(`modern${i}${s}`, a, b, -9, h, 'modern', wins(Math.hypot(b[0] - a[0], b[1] - a[1]))));
});
/** osmiboká schodišťová hala mezi nádvořími */
export const PAVILION: XZ[] = [[-8, -26], [-5.3, -21.2], [4.6, -21.2], [7.3, -26], [7.3, -35], [4.6, -39.8], [-5.3, -39.8], [-8, -35]];

/** obrys pro kolize */
export const MASS: XZ[] = [[-HALF, FRONT], [HALF, FRONT], [HALF, -55.7], [52.2, -55.7], [52.2, -48.7], [44.2, -48.7], [44.2, -60], [46, -60], [46, -106.2], [29, -106.2], [29, -73.9], [-30.4, -73.9], [-30.4, -92.6], [-47.2, -92.6], [-47.2, -36.2], [-49.6, -36.2], [-49.6, BACK], [-HALF, BACK]];

const E = Y.eave, xe = 69.55, z1 = 10.3, z0 = -9.3, ridge = 31.9, zr = 0.55, xr = 62;
const gabled = (xa: number, xb: number, xm: number, ya: number, ym: number, za: number, zb: number): P3[][] => [[[xa, ya, za], [xm, ym, za], [xm, ym, zb], [xa, ya, zb]], [[xm, ym, za], [xb, ya, za], [xb, ya, zb], [xm, ym, zb]]];
const NW: XZ[] = [[51.8, -37.8], [69.4, -37.8], [69.4, -56.4], [51.8, -56.4]], TOP: P3 = [60.6, 28.4, -47];
const PE: XZ[] = PAVILION.map(([x, z]) => [-0.35 + (x + 0.35) * 1.06, -30.5 + (z + 30.5) * 1.05]);
/** tašková krytina: přední křídlo s valbami, trakty kolem dvorů, severozápadní rizalit, schodišťová hala, zadní galerie */
export const ROOFS: P3[][] = [
  [[-xe, E, z1], [xe, E, z1], [xr, ridge, zr], [-xr, ridge, zr]], [[xe, E, z0], [-xe, E, z0], [-xr, ridge, zr], [xr, ridge, zr]], [[xe, E, z1], [xe, E, z0], [xr, ridge, zr]], [[-xe, E, z0], [-xe, E, z1], [-xr, ridge, zr]],
  ...gabled(-50.2, -33.8, -42, 19.6, 25.2, -35.8, BACK), ...gabled(-8.5, 7.8, -0.3, 13.6, 18.1, -24, BACK), ...gabled(52, 69, 60.6, Y.north, 23.1, -38.5, BACK),
  ...NW.map((a, i): P3[] => { const b = NW[(i + 1) % 4]; return [[a[0], E, a[1]], [b[0], E, b[1]], TOP]; }),
  ...PE.map((a, i): P3[] => { const b = PE[(i + 1) % 8], p = (q: XZ): P3 => [-0.35, 24.9, q[1] > -30.5 ? -26.3 : -34.3], s = p(a), t = p(b); return s[2] === t[2] ? [[a[0], 19, a[1]], [b[0], 19, b[1]], s] : [[a[0], 19, a[1]], [b[0], 19, b[1]], t, s]; }),
  [[-34.4, 13.55, -37.9], [52.3, 13.55, -37.9], [52.3, 17.7, -43.7], [-34.4, 17.7, -43.7]], [[52.3, 13.2, -49.2], [-30.4, 13.2, -49.2], [-34.4, 17.7, -43.7], [52.3, 17.7, -43.7]],
];
/** krytina lícem ven */
export const up = (p: P3[]): P3[] => { const [a, b, c] = p; return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0 ? [...p].reverse() : p; };
/** volská oka s měděnou stříškou: 14 v předním svahu a po jednom na valbách k zahradě [x, z, natočení], práh ve výšce střechy */
export const roofAt = (z: number): number => E + (z1 - z) * (ridge - E) / (z1 - zr);
export const EYES: { x: number; z: number; y: number; yaw: number }[] = [
  ...Array.from({ length: 14 }, (_, i) => ({ x: (i - 6.5) * 2 * PITCH, z: 7.6, y: roofAt(7.6), yaw: 0 })),
  { x: 66.9, z: zr, y: E + (xe - 66.9) * (ridge - E) / (xe - xr), yaw: Math.PI / 2 }, { x: 66.6, z: -47, y: E + (69.4 - 66.6) * (TOP[1] - E) / (69.4 - TOP[0]), yaw: Math.PI / 2 },
];
export const CHIMNEYS: [number, number, number, number, number, number][] = [[58.5, 59.8, -45.2, -42.7, 26, 29.6], [47, 48.2, -3.4, -1.6, 27, 33.2]];

/** portály a balkon: boční portál v poli, prostřední lichoběžník se šikmými boky a oblouky */
export const PORTAL = { half: 2.35, z: 10.5, w: 2.75, spring: 2.75, top: 5.55 };
/** obrys prostředního portálu zleva doprava */
export const PORCH: XZ[] = [[-7, FRONT], [-7, 10.3], [-6.3, 10.3], [-3.9, 13], [-3.9, 13.8], [3.9, 13.8], [3.9, 13], [6.3, 10.3], [7, 10.3], [7, FRONT]];
export const BALCONY = { x: 32.6, z: 10.75, y0: 6.1, y1: 6.75, rail: 7.75 };
/** okraj balkonu zleva doprava */
export const EDGE: XZ[] = [[-BALCONY.x, FRONT], [-BALCONY.x, BALCONY.z], [-6.6, BALCONY.z], [-4.2, 13.4], [-4.2, 14.3], [4.2, 14.3], [4.2, 13.4], [6.6, BALCONY.z], [BALCONY.x, BALCONY.z], [BALCONY.x, FRONT]];
/** stožáry na hřebeni (bez vlajek) */
export const POLES = [-61.5, 0, 61.5], POLE_TOP = 40.5;
