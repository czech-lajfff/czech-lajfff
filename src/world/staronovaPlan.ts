// Staronová synagoga (kolem 1270): společné rozměry běžného i podrobného modelu. +z k západu do Maiselovy ulice, +x k jihu
// do Červené. Půdorys z OSM a z 3D modelu IPR Praha (list Praha 7-1), osy oken a tvar štítů z fotografií.
export type XZ = [number, number];
export type P3 = [number, number, number];

/** hlavní loď: líce stěn, okap a hřeben */
export const NAVE = { x: 5.95, z0: -8.85, z1: 7, eaves: 9.2, ridge: 18.25 };
/** západní štít: pět polozubů po metru a střední hrot; výšky vrcholů */
export const TEETH = { half: 6.02, pitch: 1, w: 0.66, peaks: [11.5, 13.45, 15.25, 16.95, 18.4], shoulder: 0.85, drop: 0.92, mid: 0.42, midShoulder: 18.9, top: 19.59 };
/** východní štít: hladký trojúhelník s krycí hranou nad střechou */
export const EAST = { half: 6.02, top: 18.75 };
/** obrys západního štítu zleva dole doprava dole (x, y) */
export function westGable(): XZ[] {
  const right: XZ[] = [[TEETH.half, NAVE.eaves]];
  TEETH.peaks.forEach((y, i) => { const x = TEETH.half - i * TEETH.pitch; right.push([x, y - TEETH.shoulder], [x - TEETH.w, y], [x - TEETH.w, y - TEETH.drop], [x - TEETH.pitch, y - TEETH.drop]); });
  right.push([TEETH.mid, right[right.length - 1][1]], [TEETH.mid, TEETH.midShoulder]);
  return [...right.map(([x, y]): XZ => [-x, y]), [0, TEETH.top], ...right.reverse()];
}

/** obvod přístavků; severovýchodní část sahá za zadní stěnu */
export const ANNEX: XZ[] = [[-10.2, -10.75], [-5.4, -11.6], [-0.2, -12.05], [0, -8.85], [5.6, -9.4], [10.2, -10.1], [10.24, 11.95], [6.72, 11.2], [-7.99, 9.46], [-9.15, 8.87], [-10.2, -6]];
export const LOW = 2.9;
/** střechy přístavků */
const up = (q: P3[]): P3[] => { const [a, b, c] = q, n = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); return n < 0 ? [...q].reverse() : q; };
export const ANNEX_ROOFS: P3[][] = [
  [[5.95, 4.4, -9.45], [10.45, LOW, -10.25], [10.5, LOW, 12.12], [6.1, 4.42, 11.35]],
  [[6.1, 4.42, 11.35], [3.4, LOW, 11.02], [5.95, 4.3, 7]],
  [[5.95, 4.3, 7], [3.4, LOW, 11.02], [-8, LOW, 9.66], [-5.95, 4.12, 7]],
  [[-5.95, 4.12, -8.85], [-10.4, LOW, -10.95], [-9.35, LOW, 9], [-5.95, 4.12, 9.75]],
  [[-5.95, 4.12, -8.85], [0.1, 4.2, -8.85], [-0.05, LOW, -12.25], [-10.4, LOW, -10.95]],
].map((q) => up(q as P3[]));
/** štítové zdi přístavků nad okapem: jihozápadní štít do Maiselovy, jihovýchodní a severovýchodní konec, severozápadní křídlo */
export const ANNEX_GABLES: P3[][] = [
  [[3.5, LOW - 0.1, 10.83], [10.24, LOW - 0.1, 11.95], [10.24, LOW + 0.02, 11.95], [6.1, 4.36, 11.1], [3.5, LOW + 0.02, 10.83]],
  [[10.2, LOW - 0.1, -10.1], [5.6, LOW - 0.1, -9.4], [5.6, 4.46, -9.4], [10.2, LOW + 0.03, -10.1]],
  [[0, LOW - 0.1, -8.85], [-0.2, LOW - 0.1, -12.05], [-0.2, LOW, -12.05], [0, 4.16, -8.85]],
  [[-9.15, LOW - 0.1, 8.87], [-5.95, LOW - 0.1, 9.62], [-5.95, 4.08, 9.62], [-9.15, LOW, 8.87]],
];
/** opěráky mezi klenebními poli: [stěna, poloha, výška u stěny, vnější výška, vyložení] */
export const BUTTRESSES: ['W' | 'E' | 'S' | 'N', number, number, number, number][] = [
  ['W', -0.35, 7.4, 5.8, 1.45], ['E', 0.05, 7.2, 5.9, 1.45], ['S', 1.75, 7.7, 6.05, 1.65], ['S', -3.5, 7.7, 6.05, 1.65], ['N', 1.75, 7.7, 6.05, 1.65], ['N', -3.5, 7.7, 6.05, 1.65],
];
export const BUTTRESS_W = 0.96;
/** dvanáct úzkých oken: dvě v průčelí, po pěti na bocích [poloha, spodní hrana, šířka rozevření, vrchol] */
export const WEST_WINDOWS: [number, number, number, number][] = [[-2.5, 4.5, 1.1, 7.3], [1.95, 4.5, 1.1, 7.3]];
export const SIDE_WINDOWS: [number, number, number, number][] = [4.5, 0.35, -1.95, -5, -7.1].map((z) => [z, 4.75, 1.05, 7.3]);
/** kruhová okna východní stěny */
export const EYES: XZ[] = [[-2.5, 5.7], [2.55, 5.7]];
/** vikýře: strana, z, výška paty */
export const DORMERS: [number, number, number][] = [[1, 3.3, 10.5], [1, -2.6, 10.5], [-1, 3.3, 10.5], [-1, -2.6, 10.5]];
