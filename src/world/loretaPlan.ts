// Loreta: společné rozměry běžného i podrobného modelu celého areálu. Půdorys, střechy a výšky podle 3D modelu IPR Praha (list
// Praha 7-1), osy a členění západního průčelí podle fotografií. Výšky jsou nad terasou před vchodem, průčelí míří na +z.
import type { XZ } from './nationalTheatrePlan';

export type P3 = [number, number, number];
export type Skin = 'tile';

/** západní průčelí v rovině z: střední část a o půl metru předsazené pavilony */
export const WEST = { x0: -21.4, x1: 22.1, mid: 2.5, front: 2.95, side: 2.2, axis: 0.35, plinth: 1.5, sill: 5.75, cornice: 9.6, eaves: 10.35, attic: 10.95 };
/** osy oken pavilonů a střední části, meziokenní pilastry */
export const AXES = { pavilion: [19.95, 16.55, 13.15], mid: [9.5, 6.65], door: 3.75, pavilionPilasters: [21.35, 18.25, 14.85, 11.45], midPilasters: [8.1, 5.2] };
export const PAVILION = { inner: 10.75, outer: 21.75 };
/** edikuly nad pavilony: střed od osy, poloviční šířka, římsa, vrchol a paty soch */
export const AEDICULE = { x: 16.2, half: 2.3, sill: 11.1, window: 13.4, cornice: 14.4, top: 15.1, scroll: 16.1, statue: 15.2, wing: 3.9 };
export const GABLE = { half: 2.3, cap: 14, cornice: 14.6, arch: 15.4, top: 16, wing: 4.9 };
/** sochy na atice: vzdálenost od osy */
export const SAINTS = [20.75, 11.35, 8.0];

/** hlavní věž: čtvercová pata, osmiboké patro s hodinami, zvonice s 27 zvony, báň s lucernou */
export const TOWER = {
  x: 0.35, z: -0.65, half: 2.75, ledge: 18.3, r: 2.42, ring: 20.9, sill: 22, spring: 23.9, eaves: 25.3, clock: 19.62, clockR: 1.12,
  /** poloměr k plochám osmiúhelníku a výška */
  dome: [[2.95, 25.35], [2.45, 25.75], [2.6, 26.4], [2.55, 27.1], [2.1, 27.75], [1.5, 28.15], [1.25, 28.5]] as XZ[],
  lantern: [1.0, 28.6, 30.4] as P3, cap: [[1.5, 30.5], [1.45, 30.8], [1.1, 31.1], [0.95, 31.7], [0.5, 32.2], [0.08, 35.4]] as XZ[], ball: 35.75, star: 37.2,
};
/** dvojice věží kostela Narození Páně */
export const TWINS = { at: [[-7.4, -37.7], [9.1, -37.3]] as XZ[], half: 2.25, eaves: 18.3, dome: [[2.75, 18.4], [2.3, 18.75], [2.4, 19.3], [2.1, 20], [1.25, 20.5], [1.0, 20.8]] as XZ[], lantern: [0.75, 20.9, 22.1] as P3, cap: [[1.15, 22.2], [0.85, 22.6], [0.4, 23], [0.06, 24.6]] as XZ[], ball: 24.8, tip: 25.9 };
/** nárožní lucerny ambitu */
export const TURRETS = { at: [[-24.1, -1.3], [24.4, -0.6], [-23, -39.4], [24.6, -38]] as XZ[], r: 1.12, foot: 9.5, eaves: 13.5, dome: [[1.45, 13.55], [1.2, 13.9], [1.1, 14.5], [0.6, 15.1], [0.12, 15.6], [0.05, 16.4]] as XZ[], ball: 16.5, tip: 17.4 };
export const CASA = { x0: -3.4, x1: 4.2, z0: -25.4, z1: -13, plinth: 0.7, order: 6.6, eaves: 8.6, top: 9.6, ridge: 10.5,
  /** osy polosloupů na delší a kratší straně: úzká pole mají výklenky se sochami, široká reliéfy */
  long: [0.5, 2.1, 5.4, 7, 10.3, 11.9], short: [0.5, 2.1, 5.5, 7.1] };
/** kostel: k nádvoří klesá římsa pod mansardou na výšku ambitu; `drop` jsou výšky říms ve vrcholech půdorysu */
export const CHURCH = { eaves: 11.4, drop: [11.4, 11.4, 11.4, 11.4, 11.4, 11.4, 11.4, 11.4, 11.4, 9.7, 9.7, 11.4], plan: [[-6.1, -45.7], [-5.2, -52.4], [-4.4, -55.3], [-2.5, -56.8], [4.6, -56.8], [6.4, -55.2], [7.1, -52.4], [7.4, -45.5], [7.55, -40], [7.6, -27.5], [-6.2, -27.5], [-6.15, -40]] as XZ[] };

/** venkovní stěny ambitu: od, do, výška na začátku a na konci; obíhají tak, že `frame` dává vnější normálu */
export const OUTER: [XZ, XZ, number, number?][] = [
  [[-26.3, -42.6], [-6.1, -42.2], 7], [[7.6, -42.4], [27.1, -42.6], 7], [[27.1, -42.6], [27.1, -36.2], 6.95, 9.85], [[27.1, -36.2], [27.1, -3.8], 9.85], [[27.1, -3.8], [28.1, -3.8], 10.35], [[28.1, -3.8], [28.1, 2.2], 10.35], [[28.1, 2.2], [22.1, 2.2], 10.35],
  [[-21.4, 2.2], [-27.8, 2.2], 10.35], [[-27.8, 2.2], [-27.8, -4.5], 10.35], [[-27.8, -4.5], [-26.3, -4.5], 10.35], [[-26.3, -4.5], [-26.3, -36.6], 9.85], [[-26.3, -36.6], [-26.3, -42.6], 9.85, 6.95],
];
/** stěny do nádvoří, normála dovnitř */
export const COURT: [XZ, XZ][] = [[[22, -7.5], [-21.2, -8.3]], [[-21.2, -8.3], [-20.7, -31.6]], [[-20.7, -31.6], [-6.2, -31.3]], [[7.6, -31.2], [22.2, -30.9]], [[22.2, -30.9], [22, -7.5]]].map(([a, b]) => [b, a] as [XZ, XZ]);
export const COURT_EAVES = 9.7;

/** střechy areálu; čtyřúhelníky a trojúhelníky obíhají při pohledu shora proti směru hodin */
export function roofs(): { skin: Skin; p: P3[] }[] {
  const E = WEST.eaves + 0.1, z = WEST.mid + 0.35, R = 15.15, C = COURT_EAVES, list: { skin: Skin; p: P3[] }[] = [], t = (...p: P3[]): void => { const [a, b, c] = p; list.push({ skin: 'tile', p: (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0 ? [...p].reverse() : p }); };
  // západní křídlo s vyšším hřebenem
  const wl: P3 = [-17.8, R, -3.3], wr: P3 = [18.1, R, -2.9], sl: P3 = [-23.9, 12.7, -4.4], sr: P3 = [24.5, 12.5, -3.7];
  t([-21.4, E, z], [22.1, E, z], wr, wl); t([22.4, C, -7.9], [-21.6, C, -8.7], wl, wr);
  t([-21.4, E, z], wl, sl); t(wr, [22.1, E, z], sr); t(wl, [-21.6, C, -8.7], sl); t([22.4, C, -7.9], wr, sr);
  t([-28.1, E, 2.5], [-21.4, E, 2.5], sl); t([-28.1, E, -4.8], [-28.1, E, 2.5], sl); t([-26.3, E, -4.8], [-28.1, E, -4.8], sl);
  t([22.1, E, 2.5], [28.4, E, 2.5], sr); t([28.4, E, 2.5], [28.4, E, -4.1], sr); t([28.4, E, -4.1], [27.1, E, -4.1], sr);
  // svislé klíny mezi vyšší římsou průčelí a nižší římsou bočních křídel
  list.push({ skin: 'tile', p: [[-26.7, 9.8, -4.6], [-26.3, E, -4.8], sl] }, { skin: 'tile', p: [[27.5, 9.8, -4], sr, [27.1, E, -4.1]] });
  // boční křídla
  const bl: P3 = [-23.4, 13.4, -36], br: P3 = [24.6, 13.6, -35.5];
  t([-26.7, 9.8, -36.6], [-26.7, 9.8, -4.6], sl, bl); t([-21.6, C, -8.7], [-20.3, C, -31.2], bl, sl); t([-26.7, 6.9, -42.9], [-26.7, 9.8, -36.6], bl);
  t([27.5, 9.8, -4], [27.5, 9.8, -36.2], br, sr); t([21.8, C, -30.5], [22.4, C, -7.9], sr, br); t([27.5, 9.8, -36.2], [27.5, 6.9, -42.9], br);
  // zadní křídla po stranách kostela
  const ml: P3 = [-6.2, 13.6, -36], mr: P3 = [7.6, 13.7, -35.4];
  t([-20.3, C, -31.2], [-6.2, C, -30.9], ml, bl); t([-6.2, 6.9, -42.6], [-26.7, 6.9, -42.9], bl, ml);
  t([7.6, C, -30.8], [21.8, C, -30.5], br, mr); t([27.5, 6.9, -42.9], [7.6, 6.9, -42.7], mr, br);
  // kostel Narození Páně: mansarda u nádvoří, sedlo a závěr
  const a: P3 = [0.9, 18.5, -34.5], b: P3 = [1, 18.5, -52.2];
  t([-6.6, C, -27.1], [8, C, -27.1], [5.5, 15.5, -29.6], [-3.9, 15.5, -29.6]); t([-3.9, 15.5, -29.6], [5.5, 15.5, -29.6], a);
  t([-6.8, 11.4, -40], [-6.6, C, -27.1], [-3.9, 15.5, -29.6], [-3.7, 15.5, -37.2]); t([8, C, -27.1], [8, 11.4, -40], [5.7, 15.5, -36.7], [5.5, 15.5, -29.6]);
  t([-3.7, 15.5, -37.2], [-3.9, 15.5, -29.6], a, [0.9, 18.5, -40]); t([5.5, 15.5, -29.6], [5.7, 15.5, -36.7], [0.9, 18.5, -40], a);
  t([-6.8, 11.4, -40], [-3.7, 15.5, -37.2], [0.9, 18.5, -40]); t([5.7, 15.5, -36.7], [8, 11.4, -40], [0.9, 18.5, -40]);
  t([-5.6, 11.4, -52.6], [-6.8, 11.4, -40], [0.9, 18.5, -40], b); t([8, 11.4, -40], [7.5, 11.4, -52.6], b, [0.9, 18.5, -40]);
  const apse: XZ[] = [[7.5, -52.6], [6.8, -55.5], [4.8, -57.2], [-2.7, -57.2], [-4.8, -55.6], [-5.6, -52.6]]; for (let i = 0; i + 1 < apse.length; i++) t([apse[i][0], 11.4, apse[i][1]], [apse[i + 1][0], 11.4, apse[i + 1][1]], b);
  // Svatá chýše
  const c0 = CASA.x0 - 0.5, c1 = CASA.x1 + 0.5, d0 = CASA.z0 - 0.5, d1 = CASA.z1 + 0.5, h = CASA.top, u: P3 = [0.4, CASA.ridge, d0 + 4.2], v: P3 = [0.4, CASA.ridge, d1 - 4.2];
  t([c0, h, d1], [c1, h, d1], v); t([c1, h, d1], [c1, h, d0], u, v); t([c1, h, d0], [c0, h, d0], u); t([c0, h, d0], [c0, h, d1], v, u);
  // kaple přisazené zvenčí k bočním křídlům
  for (const [e, x0, x1] of [[-1, -31.2, -26.4], [1, 27.1, 31.8]] as const) { const k = e < 0 ? x0 + 2.4 : x1 - 3, z0 = e < 0 ? -23.8 : -22.3, z1 = e < 0 ? -17 : -15.9, m = (z0 + z1) / 2, P = (x: number, y: number, q: number): P3 => [x, y, q]; if (e < 0) { t(P(x0, 6.6, z1), P(x1, 6.6, z1), P(x1, 8.8, m), P(k, 8.8, m)); t(P(x1, 6.6, z0), P(x0, 6.6, z0), P(k, 8.8, m), P(x1, 8.8, m)); t(P(x0, 6.6, z0), P(x0, 6.6, z1), P(k, 8.8, m)); } else { t(P(x0, 6.6, z1), P(x1, 6.6, z1), P(k, 8.8, m), P(x0, 8.8, m)); t(P(x1, 6.6, z0), P(x0, 6.6, z0), P(x0, 8.8, m), P(k, 8.8, m)); t(P(x1, 6.6, z1), P(x1, 6.6, z0), P(k, 8.8, m)); } }
  return list;
}
/** přízemní přístavby: půdorys a výška stěn (kaple zvenčí, výklenkové kaple do nádvoří) */
export const ANNEX: [XZ, XZ, number][] = [[[-30.9, -23.5], [-26.2, -17.3], 6.6], [[27, -22], [31.4, -16.2], 6.6], [[-21.4, -22.6], [-17.5, -17.6], 6.3], [[18.2, -21.8], [22.2, -16.5], 6.3]];
/** kamenná balustráda s andílky před průčelím: úseky podél x a vzdálenost od průčelí */
export const FENCE = { z: 10.6, runs: [[-26.5, -9.4], [10.1, 27.2]] as XZ[], posts: [26.2, 21.9, 17.9, 13.8, 9.6], gate: 3.9 };
