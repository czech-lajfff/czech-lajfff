// Kostel svatého Tomáše na Malé Straně (Kilián Ignác Dientzenhofer, přestavba 1723–1731): společné rozměry běžného
// i podrobného modelu. Půdorys z OSM, okapy, hřebeny a věže podle 3D modelu IPR Praha, členění z fotografií
// (docs/ultra-pamatky-2.md). Osy: +z ze západního průčelí do Josefské, +x k Letenské; výšky nad dlažbou před průčelím.
import { on, up, type P3, type XZ } from './czerninPlan';
export { on, up, type P3, type XZ };

/** sokl, hlavice a kladí dolního řádu, okap lodě, kladí horního řádu, hřeben; patra věže */
export const Y = { plinth: 1.3, cap: 8.9, beam: 9.6, frieze: 10.3, cornice: 11.5, top: 12.4, nave: 20.7, eave: 21.9, upper: 22, crown: 23.8, ridge: 26.9, belt: 23.2, bell: 29, tower: 34.7, spire: 35.6 };
/** okno: osa, práh, šířka, výška a rámování: `red` červená edikula, `ear` šedá šambrána s uchy, `oval` a `blind` */
export interface Win { x: number; y: number; w: number; h: number; kind: 'red' | 'ear' | 'oval' | 'blind' }
export interface Face { id: string; at: XZ; yaw: number; len: number; y0: number; top: number; wins: Win[] }
/** stěna od `a` k `b` zleva doprava při pohledu zvenku; okna zadává souřadnice podél osy lodě */
const face = (id: string, a: XZ, b: XZ, y0: number, top: number, wins: Win[] = []): Face => ({ id, at: a, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), len: Math.hypot(b[0] - a[0], b[1] - a[1]), y0, top, wins });

/** osa průčelí a odstup od ní: levá polovina je zrcadlo pravé */
export const AXIS = 1.5;
const mirror = (p: XZ[]): XZ[] => p.map(([x, z]): XZ => [2 * AXIS - x, z]).reverse();
/** sloupové pilíře vedle portálu, pole boční lodě a šikmý nárožní pilíř */
const PIER_R: XZ[] = [[4, 29.3], [4.5, 31.3], [6.2, 30.8], [8.2, 30.45], [8.4, 29.3]], CORNER: XZ[] = [[11.6, 29.3], [11.6, 30.1], [12, 30.5], [13.7, 30.3], [15, 28.3], [13.9, 27.2]];
export const PIERS = [mirror(PIER_R), PIER_R];
/** dolní líc průčelí zleva doprava až po začátek jižní boční lodě */
export const WEST: XZ[] = [[-10.2, 29.1], [-10.2, 30.7], [-8.7, 30.6], [-8.1, 30.1], [-7.9, 29.3], ...mirror(PIER_R), [1.5, 29.05], ...PIER_R, ...CORNER];
/** části dolního líce omítnuté šedě: nárožní pilíře */
export const CORNERS: XZ[][] = [WEST.slice(0, 5), CORNER];
/** okna bočních lodí v průčelí a horní řád: pilíře nad sloupy, okno a niky */
export const AISLE_WIN = { x: 8.45, y: 2.7, w: 1.75, h: 5.4 }, PYLON = { x: 5.35, w: 2.3, z: 30.1 }, UP = { z: 29.25, half: 6.5, win: { y: 13.1, w: 2.5, h: 6.4 }, niche: 3.45 };
/** obrys štítu a dělené frontony nad sloupy (odstup od osy, výška) */
export const GABLE: XZ[] = [[-6.5, 23.8], [6.5, 23.8], [6.4, 24.2], [5, 24.3], [4.5, 24.9], [3.4, 25.1], [2.9, 25.7], [2.1, 26], [0, 27.2], [-2.1, 26], [-2.9, 25.7], [-3.4, 25.1], [-4.5, 24.9], [-5, 24.3], [-6.4, 24.2]];
export const SCROLL: XZ[] = [[6.9, 12.4], [6.5, 13.6], [5.8, 14.5], [4.8, 15.1], [3.5, 15.4]];
/** zvlněná zeď nad boční lodí mezi horním pilířem a nárožím */
export const WING: XZ[] = [[6.4, 12.4], [12.2, 12.4], [12.2, 13.9], [11, 14], [10.2, 13.4], [9.2, 13.5], [8.4, 14.6], [7.4, 15.5], [6.4, 15.8]];

/** jižní portál do Letenské: vypouklé sloupové pilíře a prohloubený střed */
export const SOUTH_Z = 10.5;
export const PORCH: XZ[] = [[13.8, 14.7], [15.5, 14.4], [15.2, 13], [14.3, 12.7], [13.9, 11.8], [13.85, 9.2], [14.3, 8], [15.1, 7.9], [15.4, 6.5], [13.6, 6.3]];
export const PORCH_PIERS: XZ[][] = [PORCH.slice(0, 4), PORCH.slice(6)];
/** sloupy portálu: odstup od osy, x, poloměr */
export const PORCH_COLUMNS: [number, number, number][] = [[3.4, 15.2, 0.62], [2.3, 14.55, 0.55]];
/** opěrné pilíře jižní lodi: střed podél osy, šířka, líc, výška */
export const BUTTRESSES: [number, number, number, number][] = [[20.6, 1.3, 15.7, 9.6], [3.55, 1.1, 14.8, 8.4], [0.45, 1.3, 14.6, 8.4], [-6.35, 1.3, 14.4, 8.4]];

const LAST = -29, NAVE_S: [XZ, XZ] = [[7.7, 28.8], [6.6, LAST]], NAVE_N: [XZ, XZ] = [[-6.2, LAST], [-4.8, 20.1]];
export const NAVE_AXES = [24, 17.3, 3.6, -3.2, -11.8, -20.2, -26], NORTH_AXES = [15.5, 9, 2.5, -4, -10.5], BAY = { half: 4.1, gable: 24.5 };
const nave = (z: number, kind: Win['kind']): Win => ({ x: z, y: 14.9, w: 2.2, h: 4.9, kind });
/** apsida zleva doprava při pohledu zvenku */
export const APSE: XZ[] = [[6.6, LAST], [5.2, -32.4], [3, -34.4], [0.2, -35], [-2.6, -34.2], [-4.9, -32.2], [-6.2, LAST]];
const south = (list: Win[]): Win[] => list.map((w) => ({ ...w, x: 28.8 - w.x })), low = (z: number, y: number, h: number): Win => ({ x: z, y, w: 1.85, h, kind: 'red' }), oval = (z: number): Win => ({ x: z, y: 10.55, w: 1.15, h: 0.95, kind: 'oval' });
export const FACES: Face[] = [
  face('naveS', ...NAVE_S, 8, Y.nave, south([...NAVE_AXES.map((z) => nave(z, 'ear')), { ...nave(SOUTH_Z, 'red'), y: 15, h: 5 }])),
  face('naveN', ...NAVE_N, 8, Y.nave, NORTH_AXES.map((z) => ({ ...nave(z, 'red'), x: z - LAST }))),
  ...APSE.slice(1).map((b, i) => face(`apse${i}`, APSE[i], b, -9, Y.nave, i === 1 || i === 4 ? [{ x: Math.hypot(b[0] - APSE[i][0], b[1] - APSE[i][1]) / 2, y: 14.9, w: 1.7, h: 4.9, kind: 'ear' }] : [])),
  face('south1', [13.9, 27.2], [13.8, 14.7], -9, 11.6, [{ ...low(24, 3.3, 5.3), kind: 'blind' as const }, low(17.4, 3.3, 5.3), oval(25.4), oval(22.7), oval(18.8), oval(16.1)].map((w) => ({ ...w, x: 27.2 - w.x }))),
  face('south2', [13.6, 6.3], [13.4, -6.8], -9, 9, [{ ...low(-2.9, 2.9, 4.6), x: 9.2 }]),
  face('south3', [13.3, -6.8], [13.3, -28.7], -9, 7.8),
  face('southEnd', [13.3, -28.7], [6.6, -28.7], -9, 7.8),
  face('northIn', [-10.6, -28.7], [-10.4, 20.1], -9, 11.1),
  face('northEnd', [-6.2, -28.7], [-10.6, -28.7], -9, 13.4),
];

/** věž [x0, x1, z0, z1], osmiboká jehla a její osa */
export const TOWER = { x0: -10.2, x1: -2.8, z0: 20.4, z1: 28.9, cx: -6.5, cz: 24.65, apex: 59.8, octagon: 3.1, y1: 37.7 };
const T = TOWER, c = (x: number, z: number): XZ => [x, z];
export const TOWER_FACES: Face[] = ([[c(T.x0, T.z1), c(T.x1, T.z1)], [c(T.x1, T.z1), c(T.x1, T.z0)], [c(T.x1, T.z0), c(T.x0, T.z0)], [c(T.x0, T.z0), c(T.x0, T.z1)]] as [XZ, XZ][]).map(([a, b], i) => face(`tower${i}`, a, b, i === 3 ? -3 : i === 2 ? 8 : 12, Y.tower));
/** kulaté okno a zvonový otvor v ose každé strany */
export const ROUND = { y: 26.5, r: 0.95 }, BELL = { w: 1.35, y: 30.9, spring: 32.7, panel: 29.9 };
/** jehla: okapový čtverec, osmiúhelník a špička; přechod náběhů drží trojúhelníky v rozích */
export const SPIRE: P3[][] = (() => {
  const e = 0.55, q: XZ[] = [[T.x0 - e, T.z1 + e], [T.x1 + e, T.z1 + e], [T.x1 + e, T.z0 - e], [T.x0 - e, T.z0 - e]], y = Y.spire, out: P3[][] = [];
  const ring = (r: number, h: number): P3[] => Array.from({ length: 8 }, (_, i): P3 => { const a = (i - 0.5) * Math.PI / 4, k = r / Math.cos(Math.PI / 8); return [T.cx + Math.sin(a) * k, h, T.cz + Math.cos(a) * k]; });
  const o = ring(T.octagon, T.y1), t = ring(T.octagon * 0.5, (T.y1 + T.apex) / 2), P = (i: number): P3 => { const [x, z] = q[(i + 4) % 4]; return [x, y, z]; };
  for (let i = 0; i < 4; i++) { const a = o[i * 2], b = o[i * 2 + 1], n = o[(i * 2 + 2) % 8], s = [[0, 1], [1, 2], [2, 3], [3, 0]][i]; out.push([P(s[0]), P(s[1]), b, a], [P(s[1]), n, b]); }
  for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; out.push([o[i], o[j], t[j], t[i]], [t[i], t[j], [T.cx, T.apex, T.cz]]); }
  return out;
})();
export const CROSS = { ball: 60.3, r: 0.42, top: 62.6 };

/** kupole nad křížením a sanktusník na východním konci hřebene */
export const DOME = { x: 1.05, z: -11.9, r: 5.55, y0: 21.5, eave: 27.9, top: 28.7, round: 25.2, shell: [[5.95, 28.7], [5.4, 29.3], [4.3, 30.2], [2.8, 30.9], [1.7, 31.2]] as XZ[], lantern: 1.25, l0: 31.2, l1: 33.3, cap: [[1.75, 33.3], [1.5, 33.7], [0.8, 34.3], [0.3, 34.9]] as XZ[], ball: 35.3, cross: 36.8 };
export const TURRET = { x: 0.85, z: -27.8, y0: 25, y1: 29.4, r: 0.72, onion: [[0.95, 29.4], [0.6, 29.8], [0.95, 30.5], [0.7, 31.2], [0.15, 31.9]] as XZ[], top: 33.4 };

/** střechy: tmavší tašky hlavní lodě a světlejší boční lodě */
const R1: P3 = [1.65, Y.ridge, 26.4], R2: P3 = [0.95, Y.ridge, -27.6], S1: P3 = [8.25, 21.7, 28.9], S2: P3 = [7.1, 21.7, LAST], N1: P3 = [-5.35, 21.7, 28.9], N2: P3 = [-6.7, 21.7, LAST];
const eaveApse = APSE.map(([x, z], i): P3 => i === 0 ? S2 : i === APSE.length - 1 ? N2 : [x * 1.08 - 0.02, 21.7, z - 0.5]);
export const NAVE_ROOF: P3[][] = [[S1, S2, R2, R1], [R1, R2, N2, N1], [N1, S1, R1], ...eaveApse.slice(1).map((b, i): P3[] => [eaveApse[i], b, R2])];
/** štít nad jižním portálem a jeho dvě střešní plochy k hlavní lodi */
const G = 8.75, Z = SOUTH_Z, B = BAY.half + 0.35, H = BAY.gable + 0.25, back = (y: number): number => 1.5 + (Y.ridge - y) / (Y.ridge - 21.7) * 6.65;
export const CROSS_GABLE: P3[][] = [[[G, 21.9, Z + B], [G, H, Z], [back(H), H, Z], [back(21.9), 21.9, Z + B]], [[G, H, Z], [G, 21.9, Z - B], [back(21.9), 21.9, Z - B], [back(H), H, Z]]];
export const AISLE_ROOF: P3[][] = [
  [[14.35, 11.9, 27.6], [14.3, 11.9, 6.3], [7.3, 14.2, 6.3], [7.7, 14.2, 28.9]],
  [[14, 9.3, 6.3], [13.9, 9.3, -6.8], [7, 12.2, -6.8], [7.3, 12.2, 6.3]],
  [[13.75, 8, -6.8], [13.75, 8, -28.9], [6.6, 11.4, -28.9], [7, 11.4, -6.8]],
  [[-10.9, 11.4, -12], [-10.8, 11.4, 20.4], [-4.8, 14.2, 20.4], [-5.7, 14.2, -12]],
  [[-10.95, 13.2, -29.1], [-10.95, 21, -20.7], [-6, 21, -20.7], [-6.2, 13.2, -29.1]],
  [[-10.95, 21, -20.7], [-10.95, 12.4, -11], [-5.7, 12.4, -11], [-6, 21, -20.7]],
];
/** vodorovné vršky pilířů za římsou v úrovni horní hrany kladí */
const lid = (...p: XZ[]): P3[] => p.map(([x, z]): P3 => [x, Y.top - 0.02, z]);
export const LIDS: P3[][] = [
  lid([-10.2, 30.7], [-8.7, 30.6], [-7.9, 29.3], [-10.2, 28.8]), lid([11.6, 30.1], [13.7, 30.3], [15, 28.3], [11.6, 28.3]), ...PIERS.map((p) => lid(p[0], p[1], p[3], p[4])),
  lid([13.4, 14.7], [15.5, 14.4], [15.2, 13], [13.4, 12.7]), lid([13.4, 12.7], [14.3, 12.7], [14.3, 8], [13.4, 8]), lid([13.4, 8], [15.1, 7.9], [15.4, 6.5], [13.4, 6.3]),
];
/** štít klášterního křídla nad severní lodí */
export const WING_END: P3[] = [[-10.6, 11, -28.7], [-10.6, 11, -11.2], [-10.6, 12.4, -11.2], [-10.6, 20.9, -20.7], [-10.6, 13.4, -28.7]];
/** edikula s nikou nad portálem: měřítko kolem spodní hrany, aby končila pod vlysem */
export const NICHE = { y: 5.35, kx: 0.92, ky: 0.8 };
/** kolize: hmota lodí, průčelí a pilíře */
export const SOLIDS: { p: XZ[]; top: number }[] = [
  { p: [[-10.2, 30.6], [-8.1, 30.1], [-7.9, 29.3], [11.6, 29.3], [11.6, 30.1], [13.7, 30.3], [15, 28.3], [13.9, 27.2], [13.3, -28.7], [-10.6, -28.7]], top: 8 },
  { p: PIERS[0], top: Y.top }, { p: PIERS[1], top: Y.top }, { p: APSE, top: Y.nave }, { p: PORCH, top: Y.top },
  ...BUTTRESSES.map(([z, w, x, top]) => ({ p: [[13.3, z + w / 2], [x, z + w / 2], [x, z - w / 2], [13.3, z - w / 2]] as XZ[], top })),
];
/** lomená čára posunutá ven o `d` (body zleva doprava při pohledu zvenku) */
export function outward(p: XZ[], d: number): XZ[] {
  const n = (a: XZ, b: XZ): XZ => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
  return p.map((q, i): XZ => { const a = n(p[Math.max(0, i - 1)], p[Math.max(1, i)]), b = n(p[Math.min(p.length - 2, i)], p[Math.min(p.length - 1, i + 1)]), t = d / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]); return [q[0] + (a[0] + b[0]) * t, q[1] + (a[1] + b[1]) * t]; });
}
