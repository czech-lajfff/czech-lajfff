// Palác Kinských (Kilián Ignác Dientzenhofer, Anselmo Lurago, 1755–1765): společné rozměry běžného i podrobného modelu.
// Půdorys z OSM, okapy, mansarda a hřeben podle 3D modelu IPR Praha (list Praha 7-1), osy a výzdoba z fotografií
// (docs/ultra-pamatky-2.md). Osy modelu: x podél průčelí k jihu, z do náměstí; výšky nad dlažbou u jižního nároží.
export type XZ = [number, number];
export type P3 = [number, number, number];

/** sokl, okna přízemí, římsa nad přízemím, okna pater (práh a výška), hlavní římsa, okap, zlom mansardy, hřeben */
export const Y = { plinth: 0.55, ground: 0.95, groundH: 2, hood: 4.05, string: 5.15, first: 6.4, firstH: 2.8, second: 12, secondH: 2.25, cornice: 14.95, eaves: 15.9, knee: 19.85, ridge: 25.7 };
export const W = { ground: 1.2, first: 1.3, second: 1.25 };

/** úsek stěny: počátek a natočení rámce (místní x doprava, z ven), rozsah a osy oken */
export interface Face { id: string; at: XZ; yaw: number; x0: number; x1: number; axes: number[]; kind: 'outer' | 'risalit' | 'middle' | 'side' | 'back' }
/** poloměr oblých bosovaných nároží do náměstí */
export const CORNER = 1.25;
const S0: XZ = [19.75, 10.6], S1: XZ = [17.8, -1.4], N0: XZ = [-19.7, 10.6], N1: XZ = [-19.5, -7.9];
const yawOut = (a: XZ, b: XZ): number => Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
const south = yawOut(S0, S1), north = yawOut(N1, N0), sLen = Math.hypot(S1[0] - S0[0], S1[1] - S0[1]), nLen = Math.hypot(N1[0] - N0[0], N1[1] - N0[1]);
export const FRONT = { outer: 10.6, middle: 11, risalit: 11.35 };
/** osy rizalitů s portály a štíty */
export const PORTALS = [-8.5, 8.6], HALF = 4.55;
const risalit = (c: number): Face => ({ id: c < 0 ? 'risalitN' : 'risalitS', at: [0, FRONT.risalit], yaw: 0, x0: c - HALF, x1: c + HALF, axes: [c - 2.55, c, c + 2.55], kind: 'risalit' });
export const FACES: Face[] = [
  { id: 'frontN', at: [0, FRONT.outer], yaw: 0, x0: N0[0] + CORNER, x1: PORTALS[0] - HALF, axes: [-17.05, -14.55], kind: 'outer' },
  risalit(PORTALS[0]),
  { id: 'middle', at: [0, FRONT.middle], yaw: 0, x0: PORTALS[0] + HALF, x1: PORTALS[1] - HALF, axes: [-2.45, 0.05, 2.55], kind: 'middle' },
  risalit(PORTALS[1]),
  { id: 'frontS', at: [0, FRONT.outer], yaw: 0, x0: PORTALS[1] + HALF, x1: S0[0] - CORNER, axes: [14.65, 17.15], kind: 'outer' },
  { id: 'south', at: S0, yaw: south, x0: CORNER, x1: sLen, axes: [2.9, 5.5, 8.1, 10.7], kind: 'side' },
  { id: 'north', at: N1, yaw: north, x0: 0, x1: nLen - CORNER, axes: [2.2, 4.8, 7.4, 10, 12.6, 15.4], kind: 'side' },
  { id: 'back', at: [4.6, -7.9], yaw: Math.PI, x0: -11.1, x1: 24.1, axes: [], kind: 'back' },
  { id: 'court', at: [4.6, -11.4], yaw: Math.PI, x0: 0, x1: 10.2, axes: [2.2, 5.1, 8], kind: 'back' },
  { id: 'courtN', at: [-5.6, -11.4], yaw: -Math.PI / 2, x0: 0, x1: 3.5, axes: [], kind: 'back' },
  { id: 'courtS', at: [4.6, -7.9], yaw: Math.PI / 2, x0: 0, x1: 3.5, axes: [], kind: 'back' },
  { id: 'east', at: S1, yaw: yawOut(S1, [15.7, -7.9]), x0: 0, x1: Math.hypot(2.1, 6.5), axes: [], kind: 'back' },
];
/** bod rámce stěny v rámci paláce */
export const on = (f: { at: XZ; yaw: number }, x: number, z: number): XZ => [f.at[0] + x * Math.cos(f.yaw) + z * Math.sin(f.yaw), f.at[1] - x * Math.sin(f.yaw) + z * Math.cos(f.yaw)];
/** oblouk nároží od průčelí k boku po `n` úsecích, odsazený o `d` ven */
export function corner(side: 'south' | 'north', n: number, d = 0): XZ[] {
  const s = side === 'south', p = s ? S0 : N0, a: XZ = [p[0] + (s ? -CORNER : CORNER), FRONT.outer], f = FACES.find((q) => q.id === side)!, b = on(f, s ? f.x0 : f.x1, 0), yaw = f.yaw;
  // Bézierova křivka s řídicím bodem v průsečíku stěn, normála se plynule otáčí
  return Array.from({ length: n + 1 }, (_, i): XZ => { const t = i / n, u = 1 - t, x = u * u * a[0] + 2 * u * t * p[0] + t * t * b[0], z = u * u * a[1] + 2 * u * t * p[1] + t * t * b[1], w = yaw * t; return [x + Math.sin(w) * d, z + Math.cos(w) * d]; });
}
/** obvod v půdorysu proti směru hodin při pohledu shora od severního nároží (průčelí se zalomením rizalitů) */
export const front = (d: number, n: number): XZ[] => {
  const o: XZ[] = [...corner('north', n, d)].reverse(), [a, b] = PORTALS, z = FRONT;
  return [...o, [a - HALF - d, z.outer + d], [a - HALF - d, z.risalit + d], [a + HALF + d, z.risalit + d], [a + HALF + d, z.middle + d], [b - HALF - d, z.middle + d], [b - HALF - d, z.risalit + d], [b + HALF + d, z.risalit + d], [b + HALF + d, z.outer + d], ...corner('south', n, d)];
};
export const MASS: XZ[] = [N1, N0, [PORTALS[0] - HALF, FRONT.outer], [PORTALS[0] - HALF, FRONT.risalit], [PORTALS[1] + HALF, FRONT.risalit], [PORTALS[1] + HALF, FRONT.outer], S0, S1, [15.7, -7.9], [4.6, -7.9], [4.6, -11.4], [-5.6, -11.4], [-5.6, -7.9]];

/** štíty nad rizality: pata, vrchol, vyložení */
export const PEDIMENT = { y: 15.35, apex: 18.35, z: FRONT.risalit };
/** balkon: deska, zábradlí; vyložení nad portály a uprostřed */
export const BALCONY = { y0: 4.95, y1: 5.35, rail: 6.35, wide: 1.95, slim: 1.2, half: 3.75, x0: PORTALS[0] - 3.75, x1: PORTALS[1] + 3.75 };
/** okraj balkonu zleva doprava; `d` odsazení dovnitř, `n` úseky přechodových křivek */
export function balconyEdge(d: number, n: number): XZ[] {
  const { half: h, wide, slim } = BALCONY, zw = FRONT.risalit + wide - d, zs = FRONT.middle + slim - d, o: XZ[] = [], [a, b] = PORTALS;
  const ease = (x0: number, z0: number, x1: number, z1: number) => { for (let i = 0; i <= n; i++) { const t = i / n; o.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * (t * t * (3 - 2 * t))]); } };
  o.push([a - h + d, FRONT.risalit], [a - h + d, zw]); ease(a + h - 0.7, zw, a + h + 0.5, zs); ease(b - h - 0.5, zs, b - h + 0.7, zw); o.push([b + h - d, zw], [b + h - d, FRONT.risalit]);
  return o;
}
/** portál: vrata s obloukem, sdružené sloupy [odsazení od osy, vyložení]; `floor` výška dlažby u severního a jižního portálu */
export const PORTAL = { floor: [-0.42, -0.08], w: 2.7, h: 4.15, r: 0.27, base: 0.45, top: 4.85, columns: [[2.05, 1.35], [2.95, 1.35], [2.95, 0.45], [2.05, 0.45]] as [number, number][] };
/** balustráda se sochami mezi štíty a sochy na štítech [x, z, y, výška, druh] */
export const ATTIC = { x0: PORTALS[0] + HALF - 0.1, x1: PORTALS[1] - HALF + 0.1, z: 11.15, y0: 15.95, y1: 17.55, posts: 4 };
export const FIGURES: { x: number; z: number; y: number; h: number; kind: 'stand' | 'recline' | 'bust'; dir: number }[] = [
  ...[0, 1, 2, 3].map((i) => ({ x: ATTIC.x0 + 0.35 + i / 3 * (ATTIC.x1 - ATTIC.x0 - 0.7), z: ATTIC.z, y: ATTIC.y1, h: 2.2, kind: 'stand' as const, dir: 1 })),
  ...PORTALS.flatMap((c) => [{ x: c, z: 11.5, y: PEDIMENT.apex + 0.1, h: 1.75, kind: 'bust' as const, dir: 1 }, ...[-1, 1].map((e) => ({ x: c + e * 2.35, z: 10.95, y: PEDIMENT.apex - 0.95, h: 1.5, kind: 'recline' as const, dir: e }))]),
];
/** zděné vikýře s oválným oknem [x, z, natočení]: nad nárožími do náměstí a nad boky */
export const DORMERS: [number, number, number][] = [[16.1, 10.75, 0], [-15.9, 10.75, 0], [...on(FACES[5], 5.4, 0.1), south], [...on(FACES[6], nLen - 5.4, 0.1), north]];
export const DORMER = { half: 1.1, sill: 15.95, top: 18.75, depth: 2.6 };
/** ploché střešní vikýře v horní ploše [x, z, natočení] */
export const HATCHES: [number, number, number][] = [[-9.5, 7.4, 0], [1.6, 7.4, 0], [10.6, 7.4, 0], [-9, -4.2, Math.PI], [8.5, -4.4, Math.PI]];
/** komíny [x, z, vrchol, šířka x, šířka z] */
export const CHIMNEYS: [number, number, number, number, number][] = [[15.2, -2.2, 25.2, 1.1, 2], [-14.6, -1.6, 25, 1.1, 2], [-2.4, -2.6, 26.6, 1.8, 0.9]];

/** krytina: spodní strmá část od okapu ke zlomu, horní valba k hřebeni; okapy vyložené o `lip` */
export const LIP = 0.8;
const e = Y.eaves, q = Y.knee, r = Y.ridge, KN: P3 = [-18.75, q, 9.4], KS: P3 = [18.75, q, 9.5], KE: P3 = [16.3, q, -1.2], KB: P3 = [14.9, q, -6.9], KW: P3 = [-18.3, q, -6.7], RN: P3 = [-11.2, r, 1.7], RS: P3 = [9.6, r, 1.5];
const eN: P3 = [-19, e, 11.45], eN2: P3 = [-20.55, e, 10], eS: P3 = [19.05, e, 11.45], eS2: P3 = [20.45, e, 10], eE: P3 = [18.65, e, -1.55], eB: P3 = [16.4, e, -8.75], eW: P3 = [-20.3, e, -8.75];
export const LOWER: P3[][] = [[eN, eS, KS, KN], [eS, eS2, KS, KS], [eS2, eE, KE, KS], [eE, eB, KB, KE], [eB, eW, KW, KB], [eW, eN2, KN, KW], [eN2, eN, KN, KN]];
export const UPPER: P3[][] = [[KN, KS, RS, RN], [KS, KE, RS], [KE, KB, RS], [KB, KW, RN, RS], [KW, KN, RN]];
/** nízká střecha zadního rizalitu do dvora */
export const REAR: P3[][] = [[[-6.4, e, -12.2], [-6.4, e, -7], [-0.5, 19.2, -5.9], [-0.5, 19.2, -9.6]], [[5.4, e, -7], [5.4, e, -12.2], [-0.5, 19.2, -9.6], [-0.5, 19.2, -5.9]], [[5.4, e, -12.2], [-6.4, e, -12.2], [-0.5, 19.2, -9.6]]];
/** prohnutí spodní části mansardy: body [podíl k zlomu, podíl výšky] */
export const CURVE: [number, number][] = [[0, 0], [0.42, 0.24], [0.74, 0.62], [1, 1]];
/** čtyřúhelník mansardy rozdělený po výšce prohnutím */
export const bend = (p: P3[]): P3[][] => CURVE.slice(1).map((b, i) => { const a = CURVE[i], m = (u: P3, v: P3, t: [number, number]): P3 => [u[0] + (v[0] - u[0]) * t[0], u[1] + (v[1] - u[1]) * t[1], u[2] + (v[2] - u[2]) * t[0]]; return [m(p[0], p[3], a), m(p[1], p[2], a), m(p[1], p[2], b), m(p[0], p[3], b)]; });
/** krytina lícem ven */
export const up = (p: P3[]): P3[] => { const [a, b, c] = p; return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0 ? [...p].reverse() : p; };
