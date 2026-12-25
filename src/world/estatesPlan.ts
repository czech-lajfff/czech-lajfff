// Stavovské divadlo (Antonín Haffenecker, 1781–1783; přestavba Achille Wolfa, 1859–1881): rozměry společné všem úrovním.
// Rámec památky: +z k Rytířské (portikus „Patriae et Musis“), −z na Ovocný trh, y = 0 je pata modelu IPR (8,29 m).
// Půdorys je OSM 5012258, výšky okapů, hřebenů, jevištní věže a štítů jsou z modelu IPR (list 7-1), členění podle fotografií.
import { frame, outset, type Win, type XZ } from './nationalTheatrePlan';

export const Y = {
  plinth: 0.8, band: 4.95, string: 5.35, floor: 6.3, order: 14.2, capital: 15.3, frieze: 16.5, cornice: 17.5, eaves: 18.5,
  terrace: 5.35, rail: 6.3, balcony: 10.9, portico: 20.5,
} as const;
/** přesah hlavní římsy před líc zdi (okapy IPR) */
export const EAVE = 0.75;

const half: XZ[] = [[6.3, -38.3], [6.3, -37.7], [11, -37.7], [11, -16], [12.75, -16], [12.75, 19.2], [10.8, 19.2], [10.8, 31.4], [7.1, 31.4], [6.9, 32], [5.8, 33.3], [5.15, 35.1], [5, 36.3]];
const mirror = (p: XZ[]): XZ[] => p.map(([x, z]): XZ => [-x, z]).reverse();
const ring = (p: XZ[]): XZ[] => [...p, ...mirror(p)];
/** zeď patra: za sloupy portiku ustupuje */
export const UPPER = ring(half);
/** zeď přízemí a kladí: sahá pod sloupy a nad ně */
export const PLAN = ring([...half.slice(0, -1), [5, 38.3]]);
export const CORNICE = outset(PLAN, EAVE);

export const WIN = {
  low: { y: 6.45, w: 1.5, h: 3 }, high: { y: 11.7, w: 1.5, h: 2.5 },
  lowArch: { y: 6.4, w: 1.75, h: 3.45, top: 'round' }, highArch: { y: 11.7, w: 1.75, h: 2.75, top: 'round' },
  gate: { y: 0.1, w: 2.9, h: 3.9, top: 'round' }, sideGate: { y: 0.1, w: 1.75, h: 3.7, top: 'round' }, door: { y: 0.15, w: 1.6, h: 3.3 },
  shop: { y: 0.3, w: 1.6, h: 3.1, top: 'round' },
} as const satisfies Record<string, Win>;
export type Kind = keyof typeof WIN;
export interface Face { part: 'rear' | 'middle' | 'front' | 'wing' | 'curve' | 'portico'; a: XZ; b: XZ; bays: [number, Kind[]][]; pilasters: number[] }

/** štíty: boční nad balkonem, zadní nad sloupy, čelní nad portikem; [střed, polovina šířky, vrchol, hloubka střechy] */
export const SIDE_GABLE = { z: 1.8, half: 8.75, top: 21.8, back: 7.6 } as const;
export const REAR_GABLE = { half: 6.4, top: 21.6, back: -34.1 } as const;
/** okenní osy pod bočním štítem */
export const LOGGIA = [-4.6, -1.4, 1.8, 5, 8.2] as const;

function sides(s: 1 | -1): Face[] {
  const face = (part: Face['part'], x: number, z0: number, z1: number, bays: [number, Kind[]][], pilasters: number[]): Face => {
    const t = (z: number): number => s > 0 ? z - z0 : z1 - z;
    return { part, a: [s * x, s > 0 ? z0 : z1], b: [s * x, s > 0 ? z1 : z0], bays: bays.map(([z, k]) => [t(z), k]), pilasters: pilasters.map(t) };
  };
  const rect: Kind[] = ['shop', 'low', 'high'];
  const wing = (part: Face['part'], p: XZ, q: XZ, bays: [number, Kind[]][], pilasters: number[]): Face => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return s > 0 ? { part, a: p, b: q, bays, pilasters } : { part, a: [-q[0], q[1]], b: [-p[0], p[1]], bays: bays.map(([t, k]) => [len - t, k]), pilasters: pilasters.map((t) => len - t) };
  };
  return [
    face('rear', 11, -37.7, -16, [[-33.6, rect], [-28.6, rect], [-23.6, rect], [-18.8, rect]], [-37.2, -35.8, -31.1, -26.1, -21.2]),
    face('middle', 12.75, -16, 19.2, [[-13.6, rect], [-9.8, rect], ...LOGGIA.map((z): [number, Kind[]] => [z, ['shop', 'lowArch', 'highArch']]), [13.4, rect], [17, rect]], [-15.4, -11.7, -7, 10.6, 15.2, 18.7]),
    face('front', 10.8, 19.2, 31.4, [[22.4, ['low', 'high']], [26.8, ['low', 'high']]], [29.2, 30.9]),
    wing('wing', [10.8, 31.4], [7.1, 31.4], [[2.25, ['door', 'low', 'high']]], [0.5]),
    wing('curve', [6.9, 32], [5.8, 33.3], [], [0.85]),
    wing('curve', [5.8, 33.3], [5.15, 35.1], [[Math.hypot(0.65, 1.8) / 2, ['sideGate', 'lowArch', 'highArch']]], []),
    wing('curve', [5.15, 35.1], [5, 36.3], [], [0.7]),
  ];
}
export const FACES: Face[] = [...sides(1), ...sides(-1), { part: 'portico', a: [5, 36.3], b: [-5, 36.3], bays: [[5, ['lowArch', 'highArch']]], pilasters: [1.05, 2.7, 7.3, 8.95] }];

/** Tržní průčelí: střední dvojice sdílí jedno pole. Krajní pole jsou slepá. */
export const MARKET_BAYS = {
  windows: [-4.2, -1.15, 1.15, 4.2],
  portals: [-4.2, 0, 4.2],
  blind: [-8.15, 8.15],
  pilasters: [-10.45, -5.85, 5.85, 10.45],
  columns: [-2.6, 2.6],
} as const;

/** sloupy portiku a jejich pata */
export const COLUMNS = { x: [-3.95, -2.3, 2.3, 3.95], z: 37.55, r: 0.47 } as const;
/** pilíře přízemí portiku: mezi nimi ustupuje vjezd */
export const GATE = { half: 1.95, z: 37.1 } as const;

/** kryté předsíně, schodiště a terasa s litinovým balkonem po obou stranách */
export const PORCH = { x0: 10.8, x1: 12.7, z0: 25.8, z1: 31.4, top: 5.35, beam: 4.55 } as const;
export const STAIR = { z0: 19.4, z1: 25.8, foot: 0.6 } as const;
export const TERRACE = { x: 14.9, z0: -15.6, z1: 19.4, posts: [-15.6, -11.7, -7.4, -4.8, -2.2, 0.4, 3.2, 5.8, 8.4, 11, 15.2, 18.6] } as const;
export const IRON = { x: 14.75, z0: -7.4, z1: 11, posts: [-7.4, -4.8, -2.2, 0.4, 3.2, 5.8, 8.4, 11], small: 13.95, wings: [[-11.7, -7.4], [11, 15.2]] as XZ[] } as const;

export type P3 = [number, number, number];
const box = (x0: number, z0: number, x1: number, z1: number): XZ[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** jevištní věž a nízké větrací nástavby na hřebeni: obrys, okap, hřeben */
export const STAGE = { p: box(-10.4, -19.6, 10.4, -2.7), foot: 19.4, eaves: 25.1, ridge: 30.9 } as const;
export const VENTS = [{ p: box(-3.8, -15.5, 3.8, -11.2), foot: 28.6, eaves: 30.6, ridge: 32.9 }, { p: box(-2.6, 7.1, 2.6, 11.8), foot: 24.6, eaves: 26.5, ridge: 27.6 }] as const;

/** krytina: 'tile' bobrovky, 'metal' plech nad portikem */
export function roofs(): { skin: 'tile' | 'metal'; p: P3[] }[] {
  const E = Y.eaves, R = 26.2, out: { skin: 'tile' | 'metal'; p: P3[] }[] = [];
  const both = (skin: 'tile' | 'metal', p: P3[]): void => { out.push({ skin, p }, { skin, p: p.map(([x, y, z]): P3 => [-x, y, z]).reverse() }); };
  const m = 13.5, r = 11.75, f = 11.55, S = SIDE_GABLE, B = REAR_GABLE;
  // boční svahy od Ovocného trhu k Rytířské
  both('tile', [[0, R, -28.2], [0, R, -16.8], [r, E, -16.8], [r, E, -38.45]]);
  both('tile', [[0, R, -16.8], [0, R, 12], [m, E, 19.95], [m, E, -16.8]]);
  both('tile', [[0, R, -16.8], [m, E, -16.8], [r, E, -16.8]]);
  both('tile', [[0, R, 12], [f, E, 19.95], [m, E, 19.95]]);
  both('tile', [[0, R, 12], [0, R, 20], [f, E, 32.15], [f, E, 19.95]]);
  // valby
  out.push({ skin: 'tile', p: [[0, R, -28.2], [r, E, -38.45], [-r, E, -38.45]] }, { skin: 'tile', p: [[0, R, 20], [-f, E, 32.15], [f, E, 32.15]] });
  // stříšky štítů
  const gx = m + 0.1;
  both('tile', [[gx, S.top, S.z], [S.back, S.top, S.z], [m, E, S.z + S.half], [gx, E, S.z + S.half]]);
  both('tile', [[S.back, S.top, S.z], [gx, S.top, S.z], [gx, E, S.z - S.half], [m, E, S.z - S.half]]);
  both('tile', [[0, B.top, -39.1], [0, B.top, B.back], [B.half + 0.6, E + 0.2, -38.1], [B.half + 0.6, E + 0.2, -39.1]]);
  // plechová střecha portiku nad prohnutými křídly
  const c = CORNICE.filter(([x, z]) => x > 0 && z > 31).map(([x, z]): P3 => [x, E, z]), top: P3 = [0, Y.portico, 29], tip: P3 = [0, Y.portico, 39.05];
  for (let i = 1; i < c.length - 1; i++) both('metal', [top, c[i + 1], c[i]]);
  both('metal', [top, tip, c[c.length - 1]]);
  // věž a nástavby
  for (const v of [STAGE, ...VENTS]) {
    const [, , [x, z1]] = v.p, z0 = v.p[0][1], o = 0.35;
    both('tile', [[0, v.ridge, z0 - o], [0, v.ridge, z1 + o], [x + o, v.eaves - 0.15, z1 + o], [x + o, v.eaves - 0.15, z0 - o]]);
  }
  return out;
}
export { frame, outset, type Win, type XZ };
