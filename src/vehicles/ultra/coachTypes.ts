// Rozměry a nátěry vozů MHD Ultra. Délky, výšky podlahy a místa dveří sedí na src/transit/models.ts, aby cestující,
// cedule linek, sběrač a kolize zůstaly na svém místě. Bez značek výrobců a dopravců.
import * as THREE from 'three';
import type { TramKind } from '../../transit/models';
import type { CoachSpec, Door, Nose } from './coach';
import { MAT } from './parts';

/** článek vozu: tvar a vzdálenost jeho předního a zadního konce (bez měchů) od čela vozu */
export interface CoachPart { key: string; from: number; to: number }
export type CoachKind = TramKind | 'bus' | 'busPid' | 'busLong' | 'trolley' | 'trolleyUp' | 'historicMotor' | 'historicTrailer'
  | `train-${'head' | 'mid' | 'tail'}` | `twin-${'head' | 'mid' | 'tail'}` | `single-${'head' | 'mid' | 'tail'}`;

export const COACHES: Record<string, CoachSpec> = {};
export const COACH_PARTS = {} as Record<CoachKind, readonly CoachPart[]>;

const door = (z: number, w: number, side: -1 | 0 | 1 = -1): Door => ({ z, w, side });
const add = (kind: CoachKind, parts: readonly CoachSpec[], gap = 0): void => {
  let s = 0;
  COACH_PARTS[kind] = parts.map((p, i) => {
    let key = `${kind}-${i}`;
    // stejný článek (druhá půlka obousměrného vozu) má jen jednu geometrii
    const same = Object.keys(COACHES).find((k) => COACHES[k] === p);
    if (same) key = same; else COACHES[key] = p;
    const from = s, to = s + p.half * 2;
    s = to + gap;
    return { key, from, to };
  });
};

// ---------- tramvaje ----------
const LOW = { w: 2.46, floor: 0.42, sill: 0.28, belt: 1.08, top: 2.22, roof: 2.82, edge: 0.3, tumble: 0.1, pane: 1.5, look: 'band' as const, seats: MAT.SEAT_RED };
const pantograph = (elbow: number) => ({ z: 0, elbow, height: 5.7 });

function articulated(kind: Exclude<TramKind, 'short'>, length: number, outer: readonly number[], joint: number, make: (i: number, last: number, half: number) => CoachSpec): void {
  const inner = length - 2 - 2 * outer.reduce((n, l) => n + l + joint, 0);
  const lens = [outer[0] + 1, ...outer.slice(1), inner, ...outer.slice(1).reverse(), outer[0] + 1];
  add(kind, lens.map((l, i) => make(i, lens.length - 1, l / 2)), joint);
}
const joints = (i: number, last: number, j: number): readonly [number, number] => [i ? j / 2 + 0.01 : 0, i < last ? j / 2 + 0.01 : 0];

// 14T: vlastní obecná příď moderní nízkopodlažní tramvaje, mírný sklon čela
const sharp: Nose = { rake: 0.44, bulge: 0.14, corner: 0.28, chin: 0.14, screen: [1.10, 2.14, 0.14], lamps: 'box', mirrors: true, sign: 2.43, parked: true };
articulated('articulated', 31, [6.6, 4.5], 0.36, (i, last, half) => ({
  ...LOW, half, joint: joints(i, last, 0.36), low: MAT.LAK_RED, mid: MAT.GLOSS, high: MAT.LAK_SILVER, roofMat: MAT.LAK_GREY,
  front: i ? undefined : sharp, rear: i === last ? { ...sharp, tail: true, sign: undefined, mirrors: false } : undefined,
  doors: [door(i === 0 ? half - 2.1 : i === last ? -half + 2.1 : 0, 1.3)], bogies: i % 2 ? undefined : [i === 0 ? 0.1 : i === last ? -0.1 : 0],
  gear: i === last / 2 ? [[-1.35, 1.0, 0.24, 1.5]] : i % 2 ? undefined : [[0.1, 2.6, 0.34, 1.6]], pantograph: i === last / 2 ? pantograph(1.1) : undefined,
}));
// 52T: vlastní obecná příď, bez masky; střídání červených a krémových článků zůstává
const newest: Nose = { rake: 0.42, bulge: 0.15, corner: 0.30, chin: 0.13, screen: [1.08, 2.16, 0.12], lamps: 'box', mirrors: true, sign: 2.43, parked: true };
articulated('52t', 31.99, [6.8, 4.5], 0.36, (i, last, half) => ({
  ...LOW, w: 2.5, half, joint: joints(i, last, 0.36), low: i % 2 ? MAT.LAK_RED : MAT.LAK_CREAM, mid: MAT.GLOSS, high: i % 2 ? MAT.LAK_RED : MAT.LAK_CREAM, roofMat: MAT.LAK_GREY,
  front: i ? undefined : newest, rear: i === last ? { ...newest, tail: true, sign: undefined, mirrors: false } : undefined,
  doors: [door(i === 0 ? half - 2.1 : i === last ? -half + 2.1 : 0, 1.5)], bogies: i === 2 ? undefined : [i === 0 ? 0.1 : i === last ? -0.1 : 0],
  gear: i === last / 2 ? [[1.4, 0.9, 0.26, 1.6]] : [[0.1, Math.min(3, half), 0.36, 1.7]], pantograph: i === last / 2 ? pantograph(-1.2) : undefined,
}));
// 15T: vlastní obecná příď, tři články na otočných podvozcích
const round: Nose = { rake: 0.40, bulge: 0.17, corner: 0.32, chin: 0.15, screen: [1.06, 2.18, 0.13], lamps: 'box', mirrors: true, sign: 2.43, parked: true };
articulated('15t', 31.4, [9.6], 0.36, (i, last, half) => ({
  ...LOW, half, joint: joints(i, last, 0.36), low: MAT.LAK_RED, stripe: [MAT.LAK_WHITE, 0.3], mid: MAT.GLOSS, high: MAT.LAK_WHITE, roofMat: MAT.LAK_GREY,
  front: i ? undefined : round, rear: i === last ? { ...round, tail: true, sign: undefined, mirrors: false } : undefined,
  doors: i === 0 ? [door(half - 2.1, 1.3), door(-half + 1.6, 1.3)] : i === last ? [door(half - 1.6, 1.3), door(-half + 2.1, 1.3)] : [door(-1.9, 1.3), door(1.9, 1.3)],
  bogies: i === 0 ? [0.4] : i === last ? [-0.4] : [], gear: i === 1 ? [[-2.6, 2, 0.3, 1.6]] : [[0, 3.4, 0.36, 1.7]], pantograph: i === 1 ? pantograph(1.1) : undefined,
}));
// KT8: hranatá obousměrná, dveře na obou bocích
const angular: Nose = { rake: 0.3, bulge: 0.05, corner: 0.2, chin: 0.06, screen: [1.12, 2.16, 0.2], lamps: 'box', mirrors: true, sign: 2.43, signW: 1.35, parked: true };
articulated('kt8', 30.3, [9.2], 0.52, (i, last, half) => ({
  ...LOW, look: 'retro', pane: 1.35, edge: 0.2, tumble: 0.04, half, joint: joints(i, last, 0.52), low: MAT.LAK_RED, stripe: [MAT.LAK_CREAM, 0.28], mid: MAT.LAK_CREAM, high: MAT.LAK_CREAM, roofMat: MAT.LAK_GREY,
  front: i ? undefined : angular, rear: i === last ? { ...angular, tail: true, sign: undefined } : undefined,
  doors: i === 0 ? [door(half - 2.1, 1.3, 0), door(-half + 2.3, 1.3, 0)] : i === last ? [door(half - 2.3, 1.3, 0), door(-half + 2.1, 1.3, 0)] : [door(0, 1.3, 0)],
  bogies: i === 0 ? [0.5] : i === last ? [-0.5] : [], gear: i === 1 ? undefined : [[0, 2.4, 0.3, 1.5]], pantograph: i === 1 ? pantograph(-1.1) : undefined,
}));
// T3: oblá čela, jednotlivá okna, světlé pásy
const egg: Nose = { rake: 0.5, bulge: 0.2, corner: 0.34, chin: 0.2, screen: [1.5, 2.44, 0.2], lamps: 'round', mirrors: true, sign: 2.66, signW: 1.1, parked: true };
add('short', [{
  half: 7.1, w: 2.5, floor: 0.84, sill: 0.42, belt: 1.55, top: 2.42, roof: 3.02, edge: 0.55, tumble: 0.12, pane: 1.25, look: 'retro', seats: MAT.SEAT_RED,
  low: MAT.LAK_RED, stripe: [MAT.LAK_CREAM, 0.3], mid: MAT.LAK_CREAM, high: MAT.LAK_CREAM, roofMat: MAT.LAK_GREY,
  front: egg, rear: { ...egg, tail: true, sign: undefined, mirrors: false }, doors: [door(5.1, 1.2), door(0.2, 1.2), door(-5.1, 1.2)], bogies: [3.2, -3.2],
  gear: [[-2.7, 1.9, 0.26, 1.2]], pantograph: { z: 0, elbow: -0.94, height: 5.7 },
}]);

// ---------- historická souprava ----------
const plank: Nose = { rake: 0.06, bulge: 0.1, corner: 0.05, chin: 0.02, screen: [1.72, 2.4, 0.3], lamps: 'round', sign: 2.62, signW: 0.8 };
const wood = { w: 2.18, floor: 0.72, sill: 0.5, belt: 1.72, top: 2.42, roof: 3.08, edge: 0.75, tumble: 0.04, pane: 1.15, look: 'wood' as const, seats: MAT.WOOD,
  low: MAT.LAK_WINE, stripe: [MAT.LAK_CREAM, 0.12] as const, mid: MAT.LAK_CREAM, high: MAT.LAK_CREAM, roofMat: MAT.LAK_DARK };
add('historicMotor', [{ ...wood, half: 4.1, front: plank, rear: { ...plank, tail: true, sign: undefined }, doors: [door(2.75, 0.72, 0), door(-2.75, 0.72, 0)], bogies: [0], pole: 5.7 }]);
add('historicTrailer', [{ ...wood, half: 3.65, front: { ...plank, sign: undefined }, rear: { ...plank, tail: true, sign: undefined }, doors: [door(2.3, 0.72, 0), door(-2.3, 0.72, 0)], bogies: [0], gear: [[-0.15, 0.82, 0.2, 0.48]] }]);

// ---------- autobusy a trolejbus ----------
const BUS = { w: 2.52, floor: 0.42, sill: 0.3, belt: 1.02, top: 2.36, roof: 3.06, edge: 0.2, tumble: 0.05, pane: 1.45, look: 'band' as const, seats: MAT.SEAT_RED, high: MAT.LAK_WHITE, roofMat: MAT.LAK_WHITE, mid: MAT.GLOSS };
const busFront: Nose = { rake: 0.22, bulge: 0.06, corner: 0.16, chin: 0.03, screen: [0.98, 2.4, 0.1], lamps: 'slim', mirrors: true, sign: 2.68 };
const busRear: Nose = { rake: 0.06, bulge: 0.02, corner: 0.08, chin: 0.02, screen: [1.5, 2.36, 0.24], lamps: 'column', tail: true, sign: 2.68, signW: 0.56 };
const city = { ...BUS, half: 6, front: busFront, rear: busRear, axles: [[3.3, true], [-2.6, false]] as const, gear: [[-0.25, 2.5, 0.25, 1.6]] as const };
add('bus', [{ ...city, low: MAT.LAK_RED, stripe: [MAT.LAK_WHITE, 0.24], doors: [door(4.75, 1.2), door(0.4, 1.25), door(-4.35, 1.2)] }]);
add('busPid', [{ ...city, low: MAT.LAK_SILVER, high: MAT.LAK_SILVER, roofMat: MAT.LAK_SILVER, doors: [door(4.75, 1.2), door(0.4, 1.25)], frames: [[MAT.LAK_RED, -3.7, -2.2], [MAT.LAK_RED, 1.6, 2.4]] }]);
for (const kind of ['busLong', 'trolley'] as const) {
  const trolley = kind === 'trolley', low = trolley ? MAT.LAK_WINE : MAT.LAK_RED, paint = { low, stripe: trolley ? undefined : [MAT.LAK_WHITE, 0.24] as const };
  // přední článek 8,9 → −1,7, zadní −2,3 → −8,9
  add(kind, [
    { ...BUS, ...paint, half: 5.3, front: busFront, joint: [0, 0.31], axles: [[2.6, true], [-3.2, false]], doors: trolley ? [door(4.05, 1.2), door(-1.4, 1.25)] : [door(4.05, 1.2), door(0.75, 1.2), door(-1.4, 1.25)], gear: [[0.7, 4.2, 0.36, 1.6]] },
    { ...BUS, ...paint, half: 3.3, rear: busRear, joint: [0.31, 0], axles: [[-0.6, false]], doors: [door(2.2, 1.25), door(-2, 1.2)], gear: trolley ? [[1.6, 1.4, 0.2, 1]] : undefined, booms: trolley ? 'down' : undefined },
  ], 0.6);
}
// pod trolejí má jiný jen zadní článek se zvednutými sběrači
add('trolleyUp', [COACHES['trolley-0'], { ...COACHES['trolley-1'], booms: 'up' }], 0.6);

// ---------- vlaky ----------
// Dvě řady patrových souprav mají stejný tvar, liší se barvou horní poloviny: tu dává dávka, geometrie je jen jedna.
type End = 'head' | 'mid' | 'tail';
const UPPER = { train: new THREE.Color(0.76, 0.77, 0.76), twin: new THREE.Color(0.025, 0.12, 0.36) };
const WHITE = new THREE.Color(1, 1, 1);
/** barva plochy `MAT.PAINT` vozu */
export const coachPaint = (kind: CoachKind): THREE.Color => (kind.startsWith('twin') ? UPPER.twin : kind.startsWith('train') ? UPPER.train : WHITE);
const DECK = { w: 2.84, floor: 0.62, sill: 0.5, belt: 1.16, top: 1.95, roof: 4.62, edge: 0.55, tumble: 0.22, pane: 1.9, look: 'band' as const, seats: MAT.SEAT_BLUE, deck: [2.42, 3.02, 3.86] as const };
const SINGLE = { w: 2.86, floor: 1.05, sill: 0.55, belt: 1.72, top: 2.78, roof: 3.98, edge: 0.6, tumble: 0.16, pane: 1.9, look: 'band' as const, seats: MAT.SEAT_BLUE };
const train = (family: 'train' | 'single', end: End): CoachSpec => {
  const single = family === 'single', base = single ? SINGLE : DECK;
  const cab: Nose = { rake: single ? 0.75 : 1.15, bulge: 0.12, corner: 0.42, chin: 0.18, screen: single ? [1.95, 3.1, 0.32] : [2.05, 3.2, 0.34], lamps: 'slim', mask: single ? MAT.LAK_RED : MAT.LAK_BLUE };
  return {
    ...base, half: 13.25, joint: [end === 'head' ? 0 : 0.41, end === 'tail' ? 0 : 0.41], doors: [door(9.1, 1.5, 0), door(-9.1, 1.5, 0)], bogies: [9, -9].map((z) => (single ? z : z * 1.22)),
    low: single ? MAT.LAK_SILVER : MAT.LAK_WHITE, mid: single ? MAT.GLOSS : MAT.PAINT, high: single ? MAT.LAK_SILVER : MAT.PAINT, roofMat: single ? MAT.LAK_GREY : MAT.LAK_DARK,
    front: end === 'head' ? cab : undefined, rear: end === 'tail' ? { ...cab, tail: true } : undefined,
    frames: single ? [[MAT.LAK_RED, 8.2, 10], [MAT.LAK_RED, -10, -8.2]] : undefined,
    gear: end === 'mid' ? [[0, 6, 0.24, 1.7]] : [[end === 'head' ? -4 : 4, 5, 0.26, 1.7]], pantograph: end === 'head' ? { z: 6, elbow: -1.2, height: single ? 5.1 : 5.7 } : undefined,
  };
};
for (const end of ['head', 'mid', 'tail'] as const) {
  const deck = train('train', end);
  add(`train-${end}`, [deck]); add(`twin-${end}`, [deck]); add(`single-${end}`, [train('single', end)]);
}
