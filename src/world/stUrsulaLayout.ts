/** Rámec vyšší OSM části 642220815 (lokální ENU, metr). */
export const ST_URSULA_CENTER: [number, number] = [-386.1898, 683.6333];
export const ST_URSULA_ANGLE = -0.233735;
export const ST_URSULA_WIDTH = 40.14;
export const ST_URSULA_DEPTH = 14.977;
export const ST_URSULA_BODY_DEPTH = 17.866;
export const ST_URSULA_EAVE_HEIGHT = 20.3;
export const ST_URSULA_HEIGHT = 28.1;
/** Nejvyšší povolená silueta štítu a vrcholové sochy (anděl na štítu podle fotografie). */
export const ST_URSULA_GABLE_HEIGHT = 30;

/** Rovnoměrná, středově souměrná místa os fasádních polí; `inset` je volný okraj na každé straně. */
export function facadeBayCenters(span: number, count: number, inset = 0): number[] {
  if (!Number.isFinite(span) || span <= 0) throw new RangeError('Šířka průčelí musí být kladná.');
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Počet polí musí být kladné celé číslo.');
  if (!Number.isFinite(inset) || inset < 0 || inset * 2 >= span) throw new RangeError('Okraj musí ponechat průčelí široké.');
  const step = (span - inset * 2) / count;
  return Array.from({ length: count }, (_, i) => -span / 2 + inset + step * (i + 0.5));
}

export type FrontPoint = readonly [number, number];
export type V3 = [number, number, number];
// Národní: západní dvě třetiny mají mírně zvlněnou uliční hranu. Východní třetina u Voršilské
// je rovná. Dva krátké lomené úseky jsou natočená nároží, nikoli okna odsazená od tělesa.
export const FRONT: FrontPoint[] = [
  [-20.0, -7.3], [-14.8, -7.3], [-13.1, -9.2], [-6.4, -9.4],
  [-4.4, -9.88], [1.0, -9.88], [7.9, -9.3], [9.7, -7.5], [20.1, -7.5],
];
export const BACK: FrontPoint[] = [[-19.8, 7.5], [1.7, 8.4], [9.8, 6.7], [19.9, 6.4]];
export const FOOTPRINT = [
  1.7, 8.4, -19.8, 7.5, -20.0, -7.3, -14.8, -7.3, -13.1, -9.2,
  -6.4, -9.4, -4.4, -9.88, 1.0, -9.88, 7.9, -9.3, 9.7, -7.5,
  20.1, -7.5, 19.9, 6.4, 9.8, 6.7,
];
/** osa průčelí; pilastry, okna a dvojice pilastrů jsou souměrně kolem ní (odečteno z fotografie) */
export const GABLE_CENTER = -2.6;
export const BIG = [GABLE_CENTER - 3.1, GABLE_CENTER + 3.1], BAYS = [GABLE_CENTER - 5.95, GABLE_CENTER + 5.95];
export const PAIRS = [GABLE_CENTER - 9.6, GABLE_CENTER - 8.4, GABLE_CENTER + 8.4, GABLE_CENTER + 9.6];
export const CORNERS = [-13.95, 8.8], EAST = 14.55, WEST = -17.4;
/** obloukový nástavec štítu od pravého ramene doleva: řídicí bod a konec kvadratických křivek nad okapem */
export const gableOutline = (): [number, number, number, number][] => [[2.7, 7.05, 1.9, 7.1], [0, 7.55, -1.9, 7.1], [-2.7, 7.05, -3.6, 5.9]];

/** břidlicová střecha: okap sleduje obrys, na obou koncích valby; trojúhelníky lícem ven */
export function roofTriangles(full: boolean): V3[][] {
  const y0 = ST_URSULA_EAVE_HEIGHT - 0.02, out: V3[][] = [], ridge = (x: number): V3 => [Math.max(-13, Math.min(13, x)), ST_URSULA_HEIGHT, -0.6];
  const ring = full ? [...FRONT, ...[...BACK].reverse()] : [FRONT[0], FRONT[2], FRONT[6], FRONT[8], BACK[3], BACK[0]], o = ([px, pz]: FrontPoint): V3 => [px * 1.01, y0, pz + (pz < 0 ? -0.3 : 0.3)];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], a = o(p), b = o(q), A = ridge(p[0]), B = ridge(q[0]);
    out.push([a, B, b]); if (A[0] !== B[0]) out.push([a, A, B]);
  });
  return out;
}
