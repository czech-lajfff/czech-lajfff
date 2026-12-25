// Národní divadlo: společný předpis pro běžný model (nationalTheatre.ts) i podrobný model Ultra.
// Půdorys, okapy a tvar střechy jsou z 3D modelu budov IPR Praha (CC BY 4.0, list Praha 7-1), osy a výšky řad oken
// z fotografií (docs/ultra-pamatky-2.md). Rámec landmarkRules `nationalTheatre`: −z k Národní, −x k řece, y od paty.
export type XZ = [number, number];

/** obrys zdí po hlavní římsu; obíhá tak, že líc hrany a→b má normálu (v, −u) */
export const PLAN: XZ[] = [
  [-21.2, -47.8], [16.2, -47.9], [20.2, 3.9], [20.9, 5.3], [21.1, 44.5], [1.7, 47.9], [-5.5, 28.4], [-10.7, 11.2], [-12.9, 5.7],
];
/** pylony trig na obou koncích severní stěny */
export const PYLONS: XZ[][] = [
  [[-21.2, -47.8], [-14, -47.85], [-13.4, -40.6], [-20.1, -40.6]],
  [[9.7, -47.9], [16.2, -47.9], [16.8, -40.6], [10.3, -40.6]],
];
/** lodžie k Národní třídě */
export const LOGGIA: XZ[] = [[-15.9, -55.4], [10, -55.3], [9.7, -47.9], [-14.3, -47.85]];
/** krytý nájezd u nábřeží (OSM 379386266) */
export const PORCH: XZ[] = [[-18.3, -28.7], [-25.3, -27.8], [-27.4, -40.3], [-20.1, -40.6]];
/** nástavba provaziště a hlediště s bání, zadní pavilon a nízké jižní křídlo */
export const DRUM: XZ[] = [[-15.9, -42], [11.3, -42.2], [15, 1.8], [-7.9, 5.1]];
export const PAVILION: XZ[] = [[-10.7, 11.2], [-6.9, 5.2], [20.9, 5.3], [21, 26.8], [-5.5, 28.4]];
export const SOUTH: XZ[] = [[-5.5, 28.4], [21, 26.8], [21.1, 44.5], [1.7, 47.9]];

export const Y = {
  plinth: 3.4, string: 9.4, floor: 10.3, rail: 11.4, order: 18.9, frieze: 21.4, cornice: 23.8, attic: 25.1,
  drumSill: 28.9, drumCornice: 33.4, drum: 34.4, drumRail: 35.3, pavilionCornice: 27.3, pavilion: 28.4, pavilionRail: 29.7,
  pylon: 28.3, crownFoot: 41.2, ledge: 42.6, crest: 44.3, finial: 48.4, pavilionRoof: 32.2, southRoof: 26.9,
} as const;

/** prstence báně [rohy v pořadí DRUM, výška] podle IPR; strmá u paty, nahoře téměř plochá */
export const DOME: { y: number; p: XZ[] }[] = [
  { y: 34.5, p: DRUM },
  { y: 36.4, p: [[-15.1, -41.1], [10.3, -41.2], [13.8, 0.9], [-7.3, 3.9]] },
  { y: 38.4, p: [[-13.9, -39.7], [8.8, -39.8], [12.1, -0.5], [-6.5, 2.1]] },
  { y: 39.6, p: [[-12.7, -38.5], [7.5, -38.6], [10.6, -1.8], [-5.7, 0.6]] },
  { y: 41.2, p: [[-10.9, -36.6], [5.6, -36.7], [8.4, -3.6], [-4.6, -1.8]] },
];
/** zlacená koruna s hřebenovou mříží */
export const CROWN: XZ[] = [[-9.6, -35.2], [4.3, -35.3], [6.9, -5], [-3.8, -3.4]];

/** druhy oken: šířka, práh, výška, záklenek a nadokenní římsa */
export interface Win { w: number; y: number; h: number; top?: 'round' | 'oval'; hood?: 'flat' | 'tri' }
export const WIN = {
  ground: { w: 1.35, y: 4.9, h: 1.7 }, mezzanine: { w: 1.35, y: 7.4, h: 1.5 },
  piano: { w: 1.7, y: 11.5, h: 3.3, hood: 'flat' }, small: { w: 1.25, y: 16.4, h: 1.15 },
  upper: { w: 1.35, y: 16.1, h: 1.8, hood: 'tri' }, oval: { w: 1.7, y: 19.75, h: 0.95, top: 'oval' },
  hall: { w: 3.1, y: 11.5, h: 6.1, top: 'round' }, niche: { w: 1.4, y: 11.6, h: 3.1, top: 'round' },
  joint: { w: 2.5, y: 11.6, h: 5.6, top: 'round' }, door: { w: 2.7, y: 3.2, h: 5, top: 'round' }, portal: { w: 2.1, y: 3.4, h: 4.6, top: 'round' }, arch: { w: 2.2, y: 3, h: 2.9, top: 'round' },
  drum: { w: 1.75, y: 30.3, h: 1.35 }, tall: { w: 1.5, y: 24.7, h: 2.3 }, attic: { w: 1.25, y: 25.5, h: 1 },
} satisfies Record<string, Win>;
export type WinKind = keyof typeof WIN;

export interface Wall { a: XZ; b: XZ; /** osa od bodu a (m) a okna nad sebou */ bays: [number, WinKind[]][]; /** pilastry mezi poli (m od a) */ order?: number[]; gallery?: { from: number; bay: number; count: number } }
const MAIN: WinKind[] = ['piano', 'small', 'oval'], REAR: WinKind[] = ['ground', 'mezzanine', 'piano', 'upper', 'oval'];
const HALL: WinKind[] = ['ground', 'mezzanine', 'hall', 'oval'];
const step = (from: number, by: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + i * by);

export const WALLS: Record<string, Wall> = {
  // stěny vedle lodžie: výklenek se sochou, nad ním reliéf
  northWest: { a: [-21.2, -47.8], b: [-14.3, -47.85], bays: [[2.6, ['niche', 'oval']]], order: [0.6, 4.7] },
  northEast: { a: [9.7, -47.9], b: [16.2, -47.9], bays: [[3.9, ['niche', 'oval']]], order: [1.9, 5.9] },
  // piazzetta: jedenáct os nad arkádou, u Národní pole pylonu
  east: { a: [16.2, -47.9], b: [20.2, 3.9], bays: [[3.6, ['ground', 'mezzanine', 'niche', 'small', 'oval']], ...step(10.9, 3.86, 11).map((s): [number, WinKind[]] => [s, ['portal', ...MAIN]])],
    order: [0.6, 6.6, ...step(8.97, 3.86, 12)], gallery: { from: 8.97, bay: 3.86, count: 11 } },
  eastPavilion: { a: [20.9, 5.3], b: [21, 26.8], bays: [2.9, 8, 11.4, 14.8, 19].map((s) => [s, REAR]), order: [0.7, 5.1, 6.3, 16.5, 17.3, 20.8] },
  eastSouth: { a: [21, 26.8], b: [21.1, 44.5], bays: [2.3, 5.7, 9.1, 12.5, 15.8].map((s) => [s, REAR]), order: [0.6, 14.1, 17.1] },
  south: { a: [21.1, 44.5], b: [1.7, 47.9], bays: [[2.8, REAR], ...[6.8, 9.7, 12.7].map((s): [number, WinKind[]] => [s, ['arch', 'mezzanine', 'piano', 'upper', 'oval']]), [16.8, REAR]], order: [0.7, 4.9, 8.25, 11.2, 14.7, 19] },
  westSouth: { a: [1.7, 47.9], b: [-5.5, 28.4], bays: [2.8, 8.6, 11.8, 15, 18.3].map((s) => [s, REAR]), order: [0.7, 4.8, 6.6, 20.1] },
  westPavilion: { a: [-5.5, 28.4], b: [-10.7, 11.2], bays: [2.5, 5.8, 8.8, 11.8, 15.4].map((s) => [s, REAR]), order: [0.7, 4.1, 13.5, 17.3] },
  westJoint: { a: [-10.7, 11.2], b: [-12.9, 5.7], bays: [[3, ['door', 'joint', 'oval']]] },
  // nábřeží: tři osy, pět velkých oken foyeru, tři osy nad nájezdem, pole pylonu
  west: { a: [-12.9, 5.7], b: [-21.2, -47.8], bays: [
    ...[2.2, 6, 9.8].map((s): [number, WinKind[]] => [s, ['ground', 'mezzanine', ...MAIN]]),
    ...[14.3, 18.9, 23.5, 28.1, 32.7].map((s): [number, WinKind[]] => [s, HALL]),
    ...[37.3, 41.1, 44.9].map((s): [number, WinKind[]] => [s, MAIN]), [50.4, ['ground', 'mezzanine', 'niche', 'small', 'oval']],
  ], order: [0.5, 4.1, 7.9, 11.9, 16.6, 21.2, 25.8, 30.4, 35.1, 39.2, 43, 46.8, 48, 53.5] },
};
/** okna nástaveb: tambur devět os, pavilon tři vysoká okna mezi dvěma malými */
export const UPPER: Record<string, Wall> = {
  drumWest: { a: DRUM[3], b: DRUM[0], bays: step(5.95, 4.47, 9).map((s) => [s, ['drum']]), order: step(3.7, 4.47, 10) },
  drumEast: { a: DRUM[1], b: DRUM[2], bays: step(4.3, 4.47, 9).map((s) => [s, ['drum']]), order: step(2.05, 4.47, 10) },
  drumNorth: { a: DRUM[0], b: DRUM[1], bays: step(4.6, 4.5, 5).map((s) => [s, ['drum']]), order: step(2.3, 4.5, 6) },
  pavilionWest: { a: [-5.5, 28.4], b: [-10.7, 11.2], bays: [[2.5, ['attic']], [5.8, ['tall']], [8.8, ['tall']], [11.8, ['tall']], [15.4, ['attic']]] },
  pavilionEast: { a: [20.9, 5.3], b: [21, 26.8], bays: [[2.9, ['attic']], [8, ['attic']], [11.4, ['attic']], [14.8, ['attic']], [19, ['attic']]] },
};
/** sochy na atice nábřeží: vzdálenost od jižního konce a počet postav (skupiny Dramatu a Zpěvu po stranách) */
export const ATTIC_FIGURES: [number, number][] = [[0.8, 1], [5.2, 3], [10.6, 1], [35.2, 1], [41.2, 3], [46.6, 1]];
/** lodžie: osy oblouků a sloupů od západní hrany */
export const LOGGIA_ARCHES = [4.75, 8.85, 12.95, 17.05, 21.15], LOGGIA_COLUMNS = [2.45, 6.8, 10.9, 15, 19.1, 23.45];

export interface Frame { u: number; v: number; len: number; yaw: number }
/** rámec stěny a→b: směr (u, v), délka a natočení, při kterém místní +z míří ven */
export function frame([ax, az]: XZ, [bx, bz]: XZ): Frame {
  const len = Math.hypot(bx - ax, bz - az), u = (bx - ax) / len, v = (bz - az) / len;
  return { u, v, len, yaw: Math.atan2(v, -u) };
}
/** obrys odsazený o `d` m ven, rohy na pokos */
export function outset(p: XZ[], d: number): XZ[] {
  return p.map((q, i) => {
    const f = frame(p[(i + p.length - 1) % p.length], q), g = frame(q, p[(i + 1) % p.length]), k = d / Math.max(0.35, 1 + f.u * g.u + f.v * g.v);
    return [q[0] + (f.v + g.v) * k, q[1] - (f.u + g.u) * k];
  });
}
