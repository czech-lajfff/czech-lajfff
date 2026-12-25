// Valdštejnský palác: společné rozměry běžného i podrobného modelu. Půdorys z OSM, střechy podle 3D modelu IPR Praha
// (list Praha 7-1), osy a členění z fotografií (docs/ultra-pamatky-2.md). Osy modelu: x k východu do zahrady, z k jihu;
// počátek je severozápadní nároží na Valdštejnském náměstí, výšky nad dlažbou náměstí.
export type XZ = [number, number];
export type P3 = [number, number, number];

/** střed obrysu OSM v osách plánu (rámec landmarkRules.TOWERS, posun v modelCenter.ts) */
export const CENTER: XZ = [25.45, 33.1];

export const Y = { ground: 1.35, band: 4.15, first: 5.55, string: 9.1, second: 10, cornice: 13.55, eaves: 15.3, garden: -2.5 };
/** okna pater: šířka, výška včetně oblouku; přízemí */
export const WINDOW = { w: 1.42, h: 2.8 };
export const SMALL = { w: 1.3, h: 1.75 };

/** nároží: SZ u náměstí, zlom ve Valdštejnské, SV, zahradní strana, sala terrena, jižní křídla */
const NW: XZ = [0, 0], KINK: XZ = [28.9, -17.6], NE: XZ = [46.7, -18.3], EA: XZ = [48.6, 29.4], SA: XZ = [49.5, 29.4], SB: XZ = [51.1, 61.5], SW: XZ = [2.3, 66.2];
/** dvory: severní čestný a jižní úzký, obvod tak, aby líc mířil do dvora */
export const COURT: XZ[] = [[42, 2.7], [15.8, 2.7], [15.9, 22.1], [42, 22.1]];
export const COURT2: XZ[] = [[34.3, 33.3], [24.4, 33.3], [24.4, 62.6], [34.3, 62.6]];

/** stěna od bodu a k b (líc vlevo ven); osy oken v metrech od a, `ground` členění přízemí */
export interface Wall { id: string; a: XZ; b: XZ; axes: number[]; dormers: number[]; ground: 'barred' | 'arches' | 'none'; columns?: boolean; portals?: number[]; relief?: number }
const spread = (len: number, n: number, edge: number): number[] => Array.from({ length: n }, (_, i) => edge + i * (len - 2 * edge) / (n - 1));
const wall = (id: string, a: XZ, b: XZ, n: number, edge: number, dormers: number[], ground: Wall['ground'], more: Partial<Wall> = {}): Wall => ({ id, a, b, axes: n ? spread(Math.hypot(b[0] - a[0], b[1] - a[1]), n, edge) : [], dormers, ground, ...more });
export const WALLS: Wall[] = [
  // hlavní průčelí o devatenácti osách: portály ve 3., 10. a 17. ose, vikýře ob osu
  wall('front', SW, NW, 19, 2.95, Array.from({ length: 10 }, (_, i) => i * 2), 'barred', { portals: [2, 9, 16], relief: 9 }),
  wall('street', NW, KINK, 9, 3.2, [0, 2, 4, 6, 8], 'barred'),
  wall('street2', KINK, NE, 5, 2.4, [1, 3], 'barred'),
  wall('east', NE, EA, 13, 2.8, [], 'arches'),
  wall('courtN', COURT[0], COURT[1], 8, 1.7, [1.25, 3.45, 5.55], 'barred'),
  wall('courtW', COURT[1], COURT[2], 6, 1.75, [], 'arches', { columns: true }),
  wall('courtS', COURT[2], COURT[3], 8, 1.7, [], 'barred'),
  wall('courtE', COURT[3], COURT[0], 6, 1.75, [], 'arches', { columns: true }),
  wall('court2N', COURT2[0], COURT2[1], 3, 1.7, [], 'barred'),
  wall('court2W', COURT2[1], COURT2[2], 8, 1.9, [], 'barred'),
  wall('court2E', COURT2[3], COURT2[0], 8, 1.9, [], 'barred'),
  wall('south', [24.4, 66.2], SW, 0, 0, [], 'none'),
  wall('southE', [24.4, 62.6], [24.4, 66.2], 0, 0, [], 'none'),
];

/** střešní roviny, okap u líce zdi */
const e = Y.eaves, p = ([x, z]: XZ, y = e): P3 => [x, y, z];
const J: P3 = [9, 23, 0.5], K: P3 = [31, 23.3, -8.2], L: P3 = [41.2, 23.1, -8], R: P3 = [9.8, 22.9, 38], S: P3 = [9.9, 22.9, 61.7], T: P3 = [20.4, 22.1, 61.7];
const C: P3 = p(COURT[0]), D: P3 = p(COURT[1]);
const PLANES: P3[][] = [
  [p(SW), S, J, p(NW)], [p(NW), J, K, p(KINK)], [p(KINK), K, L, p(NE)], [p(NE), L, [47.4, e, 2.7]],
  [D, K, J], [D, C, L, K], [[42, e, 2.7], [47.4, e, 2.7], L],
  // západní křídlo ke dvorům
  [[15.9, e, 30], D, J, R], [[15.9, e, 30], R, [24.4, e, 33.3]], [[24.4, e, 33.3], R, S, [24.4, e, 61.7]],
  [p(SW), [24.4, e, 66.2], T, S], [[24.4, e, 66.2], [24.4, e, 57.2], T], [[24.4, e, 57.2], [10, e, 57.2], [10, 22.1, 61.7], T],
  // střední křídlo mezi dvory, východní křídlo
  [[11, e, 33.3], [48.8, e, 33.3], [42.5, 20.5, 27.7], [11, 20.5, 27.7]], [[48.8, e, 22.1], [11, e, 22.1], [11, 20.5, 27.7], [42.5, 20.5, 27.7]], [[48.8, e, 33.3], [48.8, e, 22.1], [42.5, 20.5, 27.7]],
  [[42, e, 30], [46.3, 18.4, 30], [45, 17.6, -7], [42, e, -7]], [[48.6, e, 29.4], [47, e, -7], [45, 17.6, -7], [46.3, 18.4, 30]],
  // sala terrena
  [[34.3, e, 30], [42.6, 22.7, 37], [49.5, e, 29.4]], [[49.5, e, 29.4], [42.6, 22.7, 37], [44.1, 22.9, 55.6], [51.1, e, 61.5]], [[51.1, e, 61.5], [44.1, 22.9, 55.6], [34.5, e, 61.5]], [[34.5, e, 61.5], [44.1, 22.9, 55.6], [42.6, 22.7, 37], [34.3, e, 30]],
  // nízké jižní křídlo
  [[27.6, 9.3, 63], [43.6, 9.3, 63], [35.3, 15.6, 67.8]], [[43.6, 9.3, 63], [35.3, 15.6, 67.8], [36.8, 15, 82], [43.6, 9.3, 84.5]], [[43.6, 9.3, 84.5], [36.8, 15, 82], [28, 9.3, 84.5]], [[28, 9.3, 84.5], [36.8, 15, 82], [35.3, 15.6, 67.8], [27.6, 9.3, 63]],
];
/** roviny otočené lícem vzhůru */
export const ROOF: P3[][] = PLANES.map((q) => {
  const [a, b, c] = q, up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
  return up < 0 ? [...q].reverse() : q;
});
/** okapní hrany s hlavní římsou (lomené čáry proti směru hodin kolem hmoty) */
export const EAVES: { path: XZ[]; closed: boolean }[] = [
  { path: [[24.4, 66.2], SW, NW, KINK, NE, EA], closed: false }, { path: COURT, closed: true }, { path: COURT2.slice(0, 3), closed: false }, { path: [[34.3, 61.5], [34.3, 33.3]], closed: false },
];
/** komíny [x, z, výška, šířka x, šířka z] */
export const CHIMNEYS: [number, number, number, number, number][] = [[12.2, 5, 24.8, 0.9, 2], [12.6, 26, 24.6, 0.9, 2], [13, 47, 24.4, 0.9, 1.7], [24, -4.2, 24.9, 1.9, 0.9], [38, -5.6, 24.4, 1.9, 0.9], [40.8, 4.6, 18.6, 1.7, 1.2], [30, 25.8, 22.2, 1.6, 0.9], [39.6, 46, 22.8, 0.9, 1.6]];

/** sala terrena: trojosá lodžie do zahrady; osy od severu, `depth` hloubka lodžie */
export const SALA = { a: SA, b: SB, axes: [6.9, 16.07, 25.24], half: 3.85, spring: 10, floor: 0, entablature: 8.2, order: 1, depth: 9, pair: 0.72, r: 0.42, dormers: [6.9, 16.07, 25.24] };
/** nízké křídlo u zahrady: slepá arkáda a zeď s malými okny */
export const LOW = { a: [48.5, 66.3] as XZ, b: [49.3, 84.5] as XZ, top: 9.3, parapet: 10.7, bays: 6, spring: 2.1, w: 2.1, ledge: 5, tile: 7.3, y: 6.9, back: 43.6 };
/** vikýř: šířka těla, výška římsy, vrchol štítu a předek za lícem zdi */
export const DORMER = { w: 1.8, h: 2.75, rise: 0.85, back: 1.1, wide: 2.75 };

/** kolizní obrysy křídel; dvory zůstávají volné */
export const SOLIDS: { p: XZ[]; top: number }[] = [
  { p: [NW, KINK, NE, [47.6, 2.7], [15.8, 2.7], [15.9, 22.1], [48.4, 22.1], EA, SA, SB, [34.3, 61.5], [34.3, 33.3], [24.4, 33.3], [24.4, 66.2], SW], top: e },
  { p: [[42, 2.7], [47.6, 2.7], [48.4, 22.1], [42, 22.1]], top: e }, { p: [[27.6, 63], [50.1, 62], [50.1, 66.2], LOW.a, LOW.b, [28, 84.5]], top: LOW.top },
];
/** oblouk nad rovnými ostěními, zprava přes vrchol doleva; `k` vzepětí v poměru k polovině šířky */
export function arched(w: number, h: number, seg: number, k = 1): XZ[] {
  const a = w / 2, hs = h - a * k, out: XZ[] = [[-a, 0], [a, 0]];
  for (let i = 0; i <= seg; i++) out.push([a * Math.cos(Math.PI * i / seg), hs + a * k * Math.sin(Math.PI * i / seg)]);
  return out;
}
