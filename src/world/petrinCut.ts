// Zářez lanovky pod lávkou u Hladové zdi (OSM 364013303, #1344) a pod horní stanicí: trať tu ve skutečnosti leží 3–4 m pod okolním
// svahem. Výškopis hry má síť 10 m a zářez zahladil, proto se terén uvnitř obrysu nekreslí a dno se svahy staví transit/petrinCutBanks.ts.
// Prvních dvacet metrů za mostem je to naopak nízký násep. Výšky dna jsou v data/petrinHeights.ts. Čistá logika i pro worker.
import { PETRIN_BRIDGE_TOP } from '../data/petrinHeights';

/** přímá osa trasy PID v horní polovině trati: bod se staničením 400 m a směr do kopce; `u` je kladné vlevo při jízdě nahoru (na jih) */
const O = { x: -1671.189, z: 600.627, s: 400 }, DX = -0.978915, DZ = 0.204269;
/** konce obrysu (m trati): horní opěra mostu a zadní stěna haly Petřín */
export const PETRIN_CUT_FROM = PETRIN_BRIDGE_TOP, PETRIN_CUT_TO = 483.2;
/** portál horní stanice (uvnitř tloušťky čelní zdi); dál je místo svahů hala */
export const PETRIN_PORTAL = 466.15;
/** polovina dna (deska a žlab) */
export const PETRIN_CUT_FLOOR = 2.6;

/**
 * Odchylka osy koleje podle OSM (377656136, 1561339447, 377656138) od trasy PID: [staničení, u]. U Nebozízku a v horní stanici
 * zůstává trať na trase PID, aby se neposunula nástupiště a haly.
 */
const AXIS = [[286, 0], [330, -1.5], [371, -1.8], [424, -2.2], [464, 0]] as const;
/**
 * Okraj svahů od osy koleje: [staničení, vpravo (−), vlevo (+)]. Do 384. metru jsou to boky náspu, dál cihlové zdi až pod lávku
 * u Hladové zdi, nad ní svahy; u lávky a před portálem stojí svislé zdi a výřez je nejužší. V hale sahá pod její zdi, jinak by terén zasahoval na nástupiště; u dveří do parku je z něj práh.
 */
const EDGE = [[364, 6.9, 5.4], [376, 6.2, 3.7], [384, 5, 3.7], [387, 4.4, 3.05], [396, 3.05, 3.05], [414.6, 3.05, 3.05], [425, 3.05, 3.05], [428.5, 5.4, 5.6], [446, 6, 6.4], [457, 6, 6.4], [461, 3.05, 3.05], [466.15, 3.05, 3.05], [466.25, 3.4, 3.4], [481.3, 3.4, 3.4], [481.5, 3.4, 3.17], [483.2, 3.4, 3.17]] as const;
/** začátek cihlových zdí zářezu [vpravo, vlevo]: níž je terén pod úrovní trati. Vedou až k opěrám lávky. */
export const PETRIN_BRICK_FROM = [396, 387] as const;
/** úseky se zdmi bez koruny: opěry pod lávkou a křídla portálu */
export const PETRIN_WALLS = [[414.6, 425], [461, 466.15]] as const;

/** hladká křivka body [x, y, sklon]; bez sklonu má monotónní průběh a na koncích je vodorovná */
export function curve(points: readonly (readonly number[])[], x: number): number {
  const n = points.length;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  let i = 0;
  while (x > points[i + 1][0]) i++;
  const chord = (k: number) => (points[k + 1][1] - points[k][1]) / (points[k + 1][0] - points[k][0]);
  const slope = (k: number): number => {
    if (points[k].length > 2) return points[k][2];
    if (!k || k === n - 1) return 0;
    const a = chord(k - 1), b = chord(k);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  const h = points[i + 1][0] - points[i][0], t = (x - points[i][0]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * points[i][1] + (t3 - 2 * t2 + t) * h * slope(i) + (3 * t2 - 2 * t3) * points[i + 1][1] + (t3 - t2) * h * slope(i + 1);
}

/** posun osy koleje od trasy PID na daném staničení (m) */
export const petrinAxis = (s: number): number => curve(AXIS, s);
/** bod se staničením `s` a vzdáleností `u` od trasy PID */
export const petrinPoint = (s: number, u: number): [number, number] => [O.x + DX * (s - O.s) + DZ * u, O.z + DZ * (s - O.s) - DX * u];
export function petrinAt(x: number, z: number): { s: number; u: number } {
  const dx = x - O.x, dz = z - O.z;
  return { s: O.s + dx * DX + dz * DZ, u: dx * DZ - dz * DX };
}

/** okraje výřezu [u vpravo, u vlevo] od trasy PID; lomené čáry jako ve shaderu */
export function petrinEdges(s: number): [number, number] {
  let i = 0;
  while (i < KNOTS.length - 2 && s > KNOTS[i + 1][0]) i++;
  const [a, b] = [KNOTS[i], KNOTS[i + 1]], t = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0])));
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
const KNOTS: readonly (readonly [number, number, number])[] = EDGE.map(([s, right, left]) => [s, petrinAxis(s) - right, petrinAxis(s) + left]);
export const PETRIN_CUT_STATIONS: readonly number[] = EDGE.map(([s]) => s);

/** Trávník pod mostem místo plochy dráhy z OSM (1131217190), která tu vedla pod starou tratí po zemi. */
export const FUNICULAR_LAWN: readonly number[] = [[280, -5], [363.4, -5], [363.4, 2.2], [280, 2.2]].flatMap(([s, u]) => petrinPoint(s, u));

/** Leží bod v obrysu zářezu rozšířeném o `margin` metrů? */
export function inPetrinCut(x: number, z: number, margin = 0): boolean {
  const { s, u } = petrinAt(x, z);
  if (s <= PETRIN_CUT_FROM - margin || s >= PETRIN_CUT_TO + margin) return false;
  const [a, b] = petrinEdges(s);
  return u > a - margin && u < b + margin;
}

/** totéž ve fragmentu */
export const PETRIN_CUT_GLSL = `bool inPetrinCut(vec2 p, float margin) {
  p -= vec2(${O.x.toFixed(3)}, ${O.z.toFixed(3)});
  float s = ${O.s.toFixed(1)} + dot(p, vec2(${DX.toFixed(6)}, ${DZ.toFixed(6)})), u = dot(p, vec2(${DZ.toFixed(6)}, ${(-DX).toFixed(6)}));
  if (s <= ${PETRIN_CUT_FROM.toFixed(1)} - margin || s >= ${PETRIN_CUT_TO.toFixed(1)} + margin || abs(u) > 9.0) return false;
  vec2 e = vec2(${KNOTS[0][1].toFixed(3)}, ${KNOTS[0][2].toFixed(3)});
${KNOTS.slice(1).map(([s, a, b], i) => `  e = mix(e, vec2(${a.toFixed(3)}, ${b.toFixed(3)}), clamp((s - ${KNOTS[i][0].toFixed(2)}) / ${(s - KNOTS[i][0]).toFixed(2)}, 0.0, 1.0));`).join('\n')}
  return u > e.x - margin && u < e.y + margin;
}`;

/**
 * Obrys betonové desky celé trati: [staničení, okraj vpravo, okraj vlevo] od osy `petrinAt`. Do 106. metru jde trasa šikmo k této
 * ose, mezi 198. a 292. metrem je výhybna s druhou kolejí vlevo. Terén se pod deskou kreslí dál, vynechá se jen tráva.
 */
const TRACK_HALF = 2.5, SIDING = [[198, 0], [208, 1.9], [218, 3.6], [272, 3.6], [282, 1.9], [292, 0]] as const;
const TRACK: readonly (readonly [number, number, number])[] = [-1, 106, ...SIDING.map(([s]) => s), 308, 330, 350, 371, 400, 424, 432, 440, 450, 464, 500].sort((a, b) => a - b).map((s) => {
  const c = s < 106 ? (106 - s) * 0.1913 : petrinAxis(s), i = SIDING.findIndex(([q]) => q === s);
  return [s, c - TRACK_HALF, c + TRACK_HALF + (i < 0 ? 0 : SIDING[i][1])];
});
/** pod mostem je deska vysoko nad svahem a tráva pod ní roste; u opěr by do ní zasáhla */
export const UNDER_BRIDGE = [303, 359] as const;
/** Leží bod na desce trati lanovky? */
export function onFunicularTrack(x: number, z: number): boolean {
  const { s, u } = petrinAt(x, z);
  if (s > UNDER_BRIDGE[0] && s < UNDER_BRIDGE[1]) return false;
  const i = TRACK.findIndex(([q]) => s < q);
  if (i < 1) return false;
  const [a, b] = [TRACK[i - 1], TRACK[i]], t = (s - a[0]) / (b[0] - a[0]);
  return u > a[1] + (b[1] - a[1]) * t && u < a[2] + (b[2] - a[2]) * t;
}
export const FUNICULAR_TRACK_GLSL = `bool onFunicularTrack(vec2 p) {
  p -= vec2(${O.x.toFixed(3)}, ${O.z.toFixed(3)});
  float s = ${O.s.toFixed(1)} + dot(p, vec2(${DX.toFixed(6)}, ${DZ.toFixed(6)})), u = dot(p, vec2(${DZ.toFixed(6)}, ${(-DX).toFixed(6)}));
  if (s < ${TRACK[0][0].toFixed(1)} || s >= ${TRACK[TRACK.length - 1][0].toFixed(1)} || u < -6.0 || u > 24.0 || (s > ${UNDER_BRIDGE[0].toFixed(1)} && s < ${UNDER_BRIDGE[1].toFixed(1)})) return false;
  vec2 e = vec2(${TRACK[0][1].toFixed(3)}, ${TRACK[0][2].toFixed(3)});
${TRACK.slice(1).map(([s, a, b], i) => `  e = mix(e, vec2(${a.toFixed(3)}, ${b.toFixed(3)}), clamp((s - ${TRACK[i][0].toFixed(1)}) / ${(s - TRACK[i][0]).toFixed(1)}, 0.0, 1.0));`).join('\n')}
  return u > e.x && u < e.y;
}`;
