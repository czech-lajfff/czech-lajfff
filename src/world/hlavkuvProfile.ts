import type { IprFace, RoofPoint } from '../data/ipr3d';
import type { TerrainData } from '../data/types';

export const HLAVKUV = 'Hlávkův most';

// Kóty Bpv společné desky. Zaokrouhlené podle vozovky a kolejí ze ZPS/DI,
// návaznost na ostrov podle DMR 5G a shodných kót IPR. Viz docs/IPR-3D-IMPORT.md.
const SOUTH = [[725, 192.1], [746, 192.4], [780, 192.7], [817, 192.8], [838, 192.55]] as const;
const NORTH = [[901, 192.4], [922, 192.5], [1010, 192.75], [1040, 192.8], [1080, 192.7], [1109, 192.45]] as const;

function elevation(s: number, knots: readonly (readonly [number, number])[]): number {
  const i = knots.findIndex(([z]) => z >= s);
  if (i < 0) return knots[knots.length - 1][1];
  if (i === 0) return knots[0][1];
  const [a, ha] = knots[i - 1], [b, hb] = knots[i];
  return ha + (hb - ha) * (s - a) / (b - a);
}

export function hlavkuvDeck(arm: 0 | 1, az: number, uz: number, length: number, datum: number) {
  const knots = arm === 0 ? SOUTH : NORTH;
  return {
    height: (s: number) => elevation(-(az + uz * s), knots) - datum,
    breaks: [0, ...knots.map(([z]) => (-z - az) / uz).filter(s => s > 0 && s < length), length],
  };
}

// Plynulý přechod desky na ulici. Jen horní cesta na třech souších, bez terénu pod mostem.
const APPROACHES = [
  { from: -735, to: -670, center: (z: number) => 1134 + (z + 725) * 0.13,
    knots: [[670, 190.8], [700, 191.8], [725, 192.1]], ramp: 22, atStart: false, halfWidth: 23 },
  { from: -875, to: -827, center: (z: number) => 1122 + (-z - 835) * 0.055,
    knots: [[835, 192.59], [849, 192.6], [870, 192.4]], ramp: 22, atStart: true, halfWidth: 27 },
  { from: -913, to: -875, center: () => 1124,
    knots: [[875, 192.4], [902, 192.4]], ramp: 17, atStart: false, halfWidth: 24 },
  { from: -1194, to: -1160, center: (z: number) => 1137 + (-z - 1160) * 0.075,
    knots: [[1160, 191.91], [1168, 191.77], [1178, 191.95]], ramp: 18, atStart: true, halfWidth: 8 },
] as const;

export function fitHlavkuvApproaches(terrain: TerrainData): void {
  const { x0, z0, cell, nx, nz, heights, waterLevelAsl } = terrain;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (const { from, to, center, knots, ramp, atStart, halfWidth } of APPROACHES) {
    const first = Math.max(0, Math.ceil((from - z0) / cell)), last = Math.min(nz - 1, Math.floor((to - z0) / cell));
    for (let iz = first; iz <= last; iz++) {
      const z = z0 + iz * cell, x = center(z);
      const endWeight = smooth(Math.min(1, (atStart ? z - from : to - z) / ramp));
      const y = elevation(-z, knots) - waterLevelAsl;
      for (let ix = Math.max(0, Math.ceil((x - halfWidth - x0) / cell)); ix < nx && x0 + ix * cell <= x + halfWidth; ix++) {
        const offset = Math.abs(x0 + ix * cell - x);
        const weight = endWeight * smooth(Math.min(1, (halfWidth - offset) / 7));
        const i = iz * nx + ix;
        heights[i] += Math.max(0, y - heights[i]) * weight;
      }
    }
  }
}

// Na Vltavské se společný profil větví. Křižující se komunikace o úroveň níž sem nepatří.
const NORTH_EXITS = new Map<number, readonly (readonly [number, number])[]>([
  [474018437, [[1109, 192.45], [1135, 192.35], [1164, 191.95]]],
  [474018438, [[1109, 192.45], [1135, 192.35], [1163, 191.95]]],
  [995250142, [[1109, 192.45], [1124, 192.35]]],
  [142816858, [[1124, 192.35], [1139, 192.13], [1159, 191.99]]],
  [115327095, [[1109, 192.45], [1126, 192.32], [1136, 191.95]]],
  [1080841064, [[1136, 191.95], [1149, 191.45], [1168, 190.76]]],
  [1080841065, [[1109, 192.45], [1126, 192.32], [1136, 191.95], [1149, 191.45], [1168, 190.76]]],
  [1342128679, [[1124, 192.35], [1135, 192.35], [1164, 191.95]]],
]);

export const HLAVKUV_WALK = 628811876;
export const HLAVKUV_RAMP = 28159873;
// Jižní spára navazuje na mostovku. Do zlomu v −1131,1 vycházíme z DI a ZPS 500186.
// Poslední dva body jsou přizpůsobené stávající desce nájezdu a hernímu terénu.
// DI 1000414312062 a 1000414311502 a společný uzel OSM potvrzují úrovňový přechod.
const NORTH_WALK = [[1107.9, 192.44], [1114.2, 192.09], [1127, 192.31], [1131.1, 192.32],
  [1148.8, 191.38], [1152, 190.16]] as const;

export function hlavkuvNorthExit(id: number, x: number, z: number, datum: number): number | undefined {
  if (id === HLAVKUV_WALK) return elevation(-z, NORTH_WALK) - datum;
  // Pěší spoj přes oba rozbíhající se pásy, totožné kóty v uzlech aut a tramvají.
  if (id === 1342128681) return elevation(x, [[1137.4, 191.95], [1144.7, 190.93], [1156.7, 188.4]]) - datum;
  const knots = NORTH_EXITS.get(id);
  return knots && -z >= knots[0][0] ? elevation(-z, knots) - datum : undefined;
}

// Pásma jednotlivých podpěr ověřená proti půdorysům ZPS. Hrubý uzavírací plášť IPR
// pod opěrou a rozšířené patky se do kolize nedostávají.
const PIER_RANGES = [
  [[-728, -708], [-783, -775], [-845, -821]],
  [[-906, -878], [-928, -917], [-949, -937], [-969, -958], [-993, -977], [-1032, -1017], [-1076, -1060], [-1111, -1091]],
] as const;

export interface HlavkuvPier { outline: [number, number][]; base: number }
export interface HlavkuvArm { piers: HlavkuvPier[]; soffit: IprFace[] }
export interface HlavkuvSurvey { arms: [HlavkuvArm, HlavkuvArm] }

const turn = (a: RoofPoint, b: RoofPoint, c: RoofPoint) =>
  (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);

function hull(vertices: RoofPoint[]): RoofPoint[] {
  const sorted = [...new Map(vertices.map(p => [`${p[0]},${p[2]}`, p])).values()].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const chain = (points: RoofPoint[]) => {
    const result: RoofPoint[] = [];
    for (const p of points) {
      while (result.length >= 2 && turn(result[result.length - 2], result[result.length - 1], p) <= 0.01) result.pop();
      result.push(p);
    }
    return result.slice(0, -1);
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

function surveyedPiers(faces: IprFace[], arm: 0 | 1): HlavkuvPier[] {
  const vertices = faces.flatMap(f => f.points);
  return PIER_RANGES[arm].map(([a, b]) => {
    const base = arm === 0 ? -7.5 : -7.2;
    const outline = hull(vertices.filter(([x, y, z]) => x >= 1104 && x <= 1150 && y === base && z >= a - 1 && z <= b + 1));
    return { outline: outline.map(([x, , z]) => [x, z]), base };
  });
}

export function prepareHlavkuvSurvey(south: IprFace[], north: IprFace[]): HlavkuvSurvey | null {
  const piersSouth = surveyedPiers(south, 0), piersNorth = surveyedPiers(north, 1);
  // Geometrie severního uzavřeného pláště má ploché dno. Jeho skutečné klenby zůstávají v dávce.
  // Jižní pole má měřený rovný podhled, nikoli oblouk. Vybíráme jen dolů otočené plochy uvnitř polí.
  const soffit = south.filter(f => {
    const [a, b, c] = f.points;
    return turn(a, b, c) > 0.01 && f.points.every(([, y, z]) => z >= -835 && z <= -728 && y >= 6.05 && y <= 7);
  });
  if (soffit.length < 4 || [...piersSouth, ...piersNorth].some(p => p.outline.length < 3)) return null;
  return { arms: [{ piers: piersSouth, soffit }, { piers: piersNorth, soffit: [] }] };
}
