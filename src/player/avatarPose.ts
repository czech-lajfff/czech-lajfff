// Póza postavy s kostrou (C3a #67): hráč a NPC (zákazník taxi). Čistá logika bez three.js (unit testy
// v tests/unit/avatarPose.test.ts): rozměry kostry z proporcí C1a, chůze a běh s chodidlem v opoře na místě
// (inverzní kinematika nohy, fáze podle ujeté dráhy), stání, skok, plavání, sezení (sedačková lanovka), kolo,
// koloběžka a šlapadlo.
//
// Souřadnice postavy jako v C1a (`src/people/rig.ts`): počátek na zemi pod středem (u sezení na sedáku), y nahoru,
// obličej +z, levá strana +x. Všechny klouby kývají kolem osy x (rovina yz); kladný úhel = horní konec dopředu,
// dolní dozadu (noha vzad, holeň ohnutá, chodidlo špičkou dolů), stejně jako `rot` v C1a a `rotation.x` v three.js.
// Úhly v `PoseOut.rot` jsou místní (vůči rodičovské kosti), řetězce: pánev → páteř → hrudník → hlava a paže,
// pánev → stehno → holeň → chodidlo. Stehna mají pořadí Eulerových úhlů YXZ (natočení kolem svislé osy navenek),
// ostatní kosti XYZ (odtažení kolem z uvnitř, kývání kolem x navenek).
import { BOXING_PUNCH_SECONDS } from '../interiors/boxingLogic';
import { lerp, smoothstep } from '../core/util';
import { headFront } from '../people/headShape';
import type { HandGrip } from './crewPose';
import type { PaddleRig } from './paddlePose';
import type { SupGrip } from '../vehicles/supPaddle';
import type { Oars } from '../vehicles/oars';

/** kosti (pořadí ve skeletonu) */
export const BONE = {
  PELVIS: 0, SPINE: 1, CHEST: 2, HEAD: 3,
  L_UPPER_ARM: 4, L_FOREARM: 5, R_UPPER_ARM: 6, R_FOREARM: 7,
  L_THIGH: 8, L_SHIN: 9, L_FOOT: 10, R_THIGH: 11, R_SHIN: 12, R_FOOT: 13,
} as const;
export const BONE_COUNT = 14;
/** rodič kosti (−1 = kořen, kost je přímo v meshi) */
export const BONE_PARENT: readonly number[] = [-1, 0, 1, 2, 2, 4, 2, 6, 0, 8, 9, 0, 11, 12];

export type AvatarState =
  // pracovní pózy záchranných složek (crewPose.ts)
  | 'lie'
  | 'sitSupport'
  | 'kneel'
  | 'push'
  | 'hose'
  | 'tool'
  // sportovní pózy (sportPose.ts)
  | 'kick' | 'sideFoot' | 'header' | 'thighTouch' | 'vault' | 'ledge' | 'keeperSave' | 'keeper' | 'skateboard' | 'dribbleFeet' | 'defend' | 'celebrate' | 'dejected'
  | 'ground'
  | 'skate'
  | 'roll'
  | 'hardLand'
  | 'air'
  | 'swim'
  | 'sit'
  | 'lounge'
  | 'bike'
  | 'bmx'
  | 'scooter'
  | 'pedalo'
  // kolotočový kůň (horsePose.ts)
  | 'horse'
  | 'kayak'
  | 'sled'
  | 'skiClassic'
  | 'skiDouble'
  | 'skiDownhill'
  | 'skiPlow'
  | 'freefall'
  | 'canopy'
  | 'policeStop'
  | 'policeCaution'
  | 'policeGo'
  | 'pullup'
  | 'dip'
  | 'bench'
  | 'bungeePlatform'
  | 'bungee'
  | 'punch'
  | 'guard'
  | 'basketball'
  | 'climb'
  | 'paddleboard'
  | 'paddleboardKneel'
  | 'tableTennis'
  | 'rowboat';
export type BasketballPoseAction = 'dribble' | 'gather' | 'release' | 'guard';

/** rozměry kostry (souřadnice postavy ve výchozí výšce těla, viz `proportions` v C1a) */
export interface AvatarDims {
  height: number;
  hipY: number; hipX: number; kneeY: number; ankleY: number;
  beltY: number; waistY: number; chestY: number; neckY: number; chinY: number;
  /** tvář jednoduché postavy ve výšce úst (z) */
  lipZ: number;
  shoulderY: number; shoulderX: number; armTilt: number; upperArm: number; forearm: number; handLen: number;
  /** špička boty a pata vůči kotníku (z) a bříško chodidla (bod opory při chůzi) */
  toeZ: number; heelZ: number; ballZ: number;
}

/** zdroj rozměrů: podmnožina `Proportions` z C1a */
export interface DimsSource {
  height: number; hipY: number; hipX: number; kneeY: number; ankleY: number; beltY: number; waistY: number; chestY: number;
  shoulderY: number; shoulderX: number; armTilt: number; upperArm: number; forearm: number; handLen: number; footLen: number;
  headY: number; headR: number; headZ: number; chinY: number;
}

export function avatarDims(p: DimsSource): AvatarDims {
  return {
    height: p.height,
    hipY: p.hipY, hipX: p.hipX, kneeY: p.kneeY, ankleY: p.ankleY,
    beltY: p.beltY, waistY: p.waistY, chestY: p.chestY, neckY: p.shoulderY + p.height * 0.022, chinY: p.chinY, lipZ: headFront(p, 0, p.chinY + p.height * 0.024),
    shoulderY: p.shoulderY, shoulderX: p.shoulderX, armTilt: p.armTilt, upperArm: p.upperArm, forearm: p.forearm, handLen: p.handLen,
    // bota C1a: kvádr délky footLen posunutý o 0,27 délky dopředu (pata −0,23, špička +0,77)
    toeZ: p.footLen * 0.77, heelZ: -p.footLen * 0.23, ballZ: p.footLen * 0.5,
  };
}

/** věnec volantu: poloměr ke středu tloušťky (m), sklon od svislice (rad, horní okraj dál od řidiče) a natočení (rad, kladné doleva) */
export interface WheelRim { radius: number; tilt: number; turn: number }
/** dál už ruce jednoduché postavy s věncem nejdou, prokluzují po něm (podrobná přehmatává, viz RimHands v ultraReach.ts) */
export const RIM_FOLLOW = 0.6;
/** natočení rukou na věnci (rad, kladné doleva) */
export const rimAngle = (turn: number): number => Math.max(-RIM_FOLLOW, Math.min(RIM_FOLLOW, turn));
/** místo ruky (0 levá, 1 pravá) na věnci vůči jeho středu */
export function rimPoint(rim: WheelRim, side: number): Vec3 {
  const s = side ? -rim.radius : rim.radius, a = rimAngle(rim.turn), up = -s * Math.sin(a);
  return [s * Math.cos(a), up * Math.cos(rim.tilt), up * Math.sin(rim.tilt)];
}

/** místa jízdního prostředku vůči sedadlu (počátku postavy), v metrech: střed kliky, poloměr kliky, řídítka */
export interface RideRig {
  /** střed šlapací kliky (y, z), nebo null = nohy stojí (koloběžka) */
  crank: [number, number] | null;
  crankR: number;
  /** úhel kliky, kterou otáčí vozidlo (rad); bez něj ji podle rychlosti otáčí postava */
  turn?: number;
  /** Řídítka kola: půl rozteče gripů, natočení (rad, kladné doleva) a o kolik jsou za osou řízení; střed rovných je v `grip`. */
  bar?: { half: number; turn: number; behind: number };
  /** úchop řídítek (y, z), nebo null = ruce na stehnech */
  grip: [number, number] | null;
  /** Skutečný úchop volantu vůči kořeni postavy: půlšířka, výška a vzdálenost. */
  wheelGrip?: readonly [number, number, number];
  /** Věnec volantu se středem ve `wheelGrip` (y, z): ruce ho drží na 9 a 3 hodinách a otáčejí se s ním. */
  wheelRim?: WheelRim;
  /** Levá a pravá ruka každá na svém místě (páka a pult řidiče tramvaje, viz `leverHands`): metry vůči kořeni postavy; jen bez `wheelGrip`. */
  hands?: readonly [HandGrip, HandGrip];
  footwell?: readonly [number, number];
  /** pádlo kajaku nebo raftu; `grip` pak neplatí */
  paddle?: PaddleRig;
  /** pádlo paddleboardu v soustavě postavy */
  sup?: SupGrip;
  /** vesla pramičky */
  oars?: Oars;
  /** opěradlo: záklon trupu (sedačka, šlapadlo) */
  recline?: number;
}

/** Targets are relative to the avatar root, in its local Y/Z climbing plane. */
export interface ClimbPoseTargets {
  leftHand: readonly [number, number];
  rightHand: readonly [number, number];
  leftFoot: readonly [number, number];
  rightFoot: readonly [number, number];
  /** Vzdálenost rukou a chodidel od osy těla (0 = u osy: okap, sloup); bez ní visí ruce i nohy v šíři ramen a kyčlí. */
  width?: number;
}

/** výchozí geometrie jízdy podle modelů (src/vehicles/models.ts, vůči sedlu / stupátku) */
export const RIDE_RIGS: Record<'bike' | 'scooter' | 'pedalo' | 'sit', RideRig> = {
  // sedlo 0,95 m nad zemí, z −0,12; střed kliky y 0,5, z 0,1; řídítka y 1,05, z 0,45
  bike: { crank: [-0.45, 0.22], crankR: 0.13, grip: [0.1, 0.57] },
  // stupátko 0,2 m; řídítka y 1,13, z 0,5
  scooter: { crank: null, crankR: 0, grip: [0.93, 0.5] },
  // šlapadlo: sedák 0,61 m, z −0,12. Krátká klika vedle skříně, vzdálenost nastavitelná podle nohou.
  pedalo: { crank: [-0.07, 0.87], crankR: 0.055, grip: null, recline: 0.12 },
  // sedačka lanovky: sedák v počátku, bezpečnostní tyč 0,36 m nad ním a 0,3 m vpředu
  sit: { crank: null, crankR: 0, grip: [0.36, 0.3], recline: 0.08 },
};


/** výstup pózy: posun pánve vůči klidové poloze a místní úhly kostí [x, y, z] */
export interface PoseOut {
  /** posun pánve do strany (kladně doleva); bez hodnoty žádný */
  pelvisX?: number;
  /** odlehčená noha (0 levá, 1 pravá) a o kolik pod pánví klesne */
  freeLeg?: number;
  freeDrop?: number;
  pelvisY: number;
  pelvisZ: number;
  rot: Float64Array;
}

/** Úchyty a podlaha konkrétního venkovního nářadí v místní soustavě hráče. */
export interface FitnessPoseRig {
  barY?: number;
  gripHalfWidth?: number;
  gripZ?: number;
  groundY?: number;
  surfaceY?: number;
}

/** Sbalení kolem pánve při kotoulu, hluboký podřep po tvrdém dopadu. */
export function landingPose(d: AvatarDims, roll: boolean, phase: number, out: PoseOut): void {
  out.rot.fill(0);
  out.pelvisY = -0.22 * d.height;
  out.pelvisZ = 0;
  out.rot[BONE.PELVIS*3] = roll ? 2*Math.PI*phase : 0.25;
  out.rot[BONE.SPINE*3] = roll ? 0.85 : 0.55;
  out.rot[BONE.HEAD*3] = roll ? 0.5 : -0.35;
  for (const thigh of [BONE.L_THIGH, BONE.R_THIGH]) {
    out.rot[thigh*3] = -1.25;
    out.rot[(thigh+1)*3] = 2.15;
    out.rot[(thigh+2)*3] = -0.9;
  }
  for (const arm of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
    out.rot[arm*3] = -0.9; out.rot[(arm+1)*3] = -1.3;
  }
}

/** Po prolnutí s letovou pózou posadí sbalenou kostru nejnižším bodem na zem.
 *  Hlava je při převalení níž než chodidla; těžiště proto nesmí mít pevnou výšku. */
export function supportLanding(d: AvatarDims, out: PoseOut): void {
  const r = out.rot, p = r[BONE.PELVIS * 3], spine = p + r[BONE.SPINE * 3];
  const chest = spine + r[BONE.CHEST * 3], head = chest + r[BONE.HEAD * 3];
  const chestY = (d.beltY - d.hipY) * Math.cos(p) + (d.chestY - d.beltY) * Math.cos(spine);
  const neckY = chestY + (d.neckY - d.chestY) * Math.cos(chest);
  const radius = (d.height - d.chinY) / 2;
  let low = Math.min(-0.09 * d.height, chestY - 0.1 * d.height,
    neckY + (d.height - radius - d.neckY) * Math.cos(head) - radius);
  for (const thigh of [BONE.L_THIGH, BONE.R_THIGH]) {
    const t = p + r[thigh * 3], s = t + r[(thigh + 1) * 3], f = s + r[(thigh + 2) * 3];
    const knee = (d.kneeY - d.hipY) * Math.cos(t);
    const sole = knee + (d.ankleY - d.kneeY) * Math.cos(s) - d.ankleY * Math.cos(f);
    low = Math.min(low, knee - d.height * 0.04, sole - d.toeZ * Math.sin(f), sole - d.heelZ * Math.sin(f));
  }
  out.pelvisY = -low - d.hipY;
}

export function newPose(): PoseOut {
  return { pelvisY: 0, pelvisZ: 0, rot: new Float64Array(BONE_COUNT * 3) };
}

export function copyPose(src: PoseOut, dst: PoseOut): PoseOut {
  dst.pelvisY = src.pelvisY; dst.pelvisZ = src.pelvisZ; dst.rot.set(src.rot);
  return dst;
}

/** lineární prolnutí pózy `a` → `b` váhou w do `out` (smí být `a`); úhly jdou po nejkratší dráze přes ±π */
export function blendPose(a: PoseOut, b: PoseOut, w: number, out: PoseOut): PoseOut {
  out.pelvisY = a.pelvisY + (b.pelvisY - a.pelvisY) * w;
  out.pelvisZ = a.pelvisZ + (b.pelvisZ - a.pelvisZ) * w;
  for (let i = 0; i < out.rot.length; i++) {
    const delta = wrapAngle(b.rot[i] - a.rot[i]);
    out.rot[i] = wrapAngle(a.rot[i] + delta * w);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// geometrie v rovině yz

/** otočí vektor (y, z) o úhel a (shodně s `rot` v C1a) */
export function rotYZ(y: number, z: number, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a);
  return [y * c - z * s, y * s + z * c];
}

/**
 * Dvoučlánková inverzní kinematika v rovině yz. Kořen (kyčel/rameno) v (ry, rz), cíl (konec dolního článku) v (ty, tz).
 * `bendBack` = střední kloub se ohýbá dozadu (koleno: holeň vzad, kladný úhel), jinak dopředu (loket). Nedosažitelný
 * cíl: končetina se natáhne k němu. Vrací absolutní úhel horního článku a relativní úhel středního kloubu v intervalu
 * [−π, π], aby šly pózy lineárně prolnout bez otočky o 2π. Nulová délka kosti nevrací NaN: nulové oba články
 * vrátí [0, 0], jinak zbývající článek míří od kořene k cíli.
 */
export function twoBoneIK(ry: number, rz: number, ty: number, tz: number, l1: number, l2: number, bendBack: boolean): [number, number] {
  const dy = ty - ry, dz = tz - rz;
  // směr kořen → cíl jako úhel visícího článku: (0, −1) otočené o a = (−cos a, −sin a)
  const aim = Math.atan2(-dz, -dy);
  if (l1 <= 0 || l2 <= 0) {
    if (l1 <= 0 && l2 <= 0) return [0, 0];
    return [wrapAngle(aim), 0];
  }
  const d = Math.min(Math.max(Math.hypot(dy, dz), Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.99999);
  const alpha = Math.acos(clamp1((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const mid = Math.PI - Math.acos(clamp1((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2)));
  const upper = wrapAngle(bendBack ? aim - alpha : aim + alpha);
  return bendBack ? [upper, mid] : [upper, -mid];
}

const clamp1 = (x: number) => (x < -1 ? -1 : x > 1 ? 1 : x);
const TAU = Math.PI * 2;

/** Úhel převede na stejnou otočku v (−π, π]; po 2π periodických úhlech drží pózy mezi snímky spojité. */
function wrapAngle(a: number): number {
  if (!Number.isFinite(a)) return a;
  const r = a % TAU;
  return r > Math.PI ? r - TAU : r <= -Math.PI ? r + TAU : r;
}

/** poloha kotníku, když bříško chodidla stojí v (0, bz) a pata je zvednutá o úhel `heel` (rotace kolem bříška) */
function ankleFromBall(d: AvatarDims, bz: number, heel: number): [number, number] {
  const [y, z] = rotYZ(d.ankleY, -d.ballZ, heel);
  return [y, bz + z];
}

/**
 * Nejmenší zvednutí paty, při kterém noha s kyčlí v (hy, hz) dosáhne na kotník (bříško stojí v bz). Pata se zvedá
 * na konci opory (odraz přes špičku); bez toho by se pánev musela propadat.
 */
export function heelLift(d: AvatarDims, hy: number, hz: number, bz: number, reach: number): number {
  const far = (a: number) => { const [y, z] = ankleFromBall(d, bz, a); return Math.hypot(hy - y, hz - z) - reach; };
  if (far(0) <= 0) return 0;
  let lo = 0, hi = 1.3;
  if (far(hi) > 0) return hi;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (far(m) > 0) lo = m; else hi = m; }
  return hi;
}

// ---------------------------------------------------------------------------------------------------------------
// chůze a běh

export interface GaitParams {
  /** délka dvojkroku (m, souřadnice postavy) */
  cycle: number;
  /** podíl opory v cyklu jedné nohy */
  stance: number;
  /** 0 chůze … 1 běh */
  run: number;
  /** podrobná postava: propnutější noha, dosednutí na patu, nízký švih a odraz ze špičky */
  natural?: boolean;
}

/**
 * Parametry chůze podle rychlosti (m/s v souřadnicích postavy, tj. dělené měřítkem). Dvojkrok se s rychlostí
 * prodlužuje (svižná chůze 2,4 m/s ≈ 1,65 m, kadence ~175 kroků/min; běh 6,2 m/s ≈ 3,1 m, ~240 kroků/min), opora
 * se zkracuje (chůze ~0,58, běh ~0,3 s fází letu). Délka se škáluje výškou těla.
 * `jog` = od jaké a do jaké rychlosti chůze přechází v běh (m/s).
 */
export function gaitParams(speed: number, height: number, jog: readonly [number, number] = [2.8, 4.6]): GaitParams {
  const k = height / 1.75;
  const run = smoothstep(jog[0], jog[1], speed);
  const walkCycle = Math.min(Math.max(0.8 + 0.34 * speed, 0.95), 1.75);
  const runCycle = Math.min(Math.max(1.2 + 0.3 * speed, 1.9), 3.2);
  return { cycle: k * lerp(walkCycle, runCycle, run), stance: lerp(0.6 - 0.02 * Math.min(speed, 2.5), 0.3, run), run };
}

/** posun fáze chůze (0..1 = dvojkrok) po ujeté dráze `dist` (souřadnice postavy): fáze podle dráhy, bez klouzání */
export function advanceGait(phase: number, dist: number, p: GaitParams): number {
  const ph = phase + dist / p.cycle;
  return ph - Math.floor(ph);
}

/** sklon chodidla při dosednutí na patu (rad), jen podrobná postava */
const STRIKE = 0.3;
/** zvednutí paty při odrazu ze špičky (rad) */
const PUSH = 1.15;
/** dosah nohy (kyčel → kotník) s rezervou, aby koleno nebylo v póze úplně propnuté */
function legReach(d: AvatarDims): number {
  return (d.hipY - d.ankleY) * 0.985;
}

/** bříško chodidla v opoře: z vůči kyčli podle fáze opory u ∈ [0, stance) (lineárně, rychlostí těla) */
function stanceBall(u: number, p: GaitParams, front: number): number {
  return front - (u / p.stance) * p.stance * p.cycle;
}

/**
 * Chůze/běh: póza pro fázi `phase` (0..1, levá noha dosedá v 0, pravá v 0,5) a parametry `p`. Bříško chodidla
 * v opoře se vůči tělu posouvá přesně rychlostí těla (v souřadnicích světa stojí), pánev se zvedá a klesá (obrácené
 * kyvadlo při chůzi, pružení při běhu), pata se na konci opory zvedá, švih je oblouk mezi odrazem a dosednutím.
 * `out.feet` (volitelně) dostane polohu bříška chodidla (y, z) vůči počátku pro testy.
 */
export function gaitPose(d: AvatarDims, phase: number, p: GaitParams, out: PoseOut, feet?: number[]): PoseOut {
  const fine = p.natural ? 1 - p.run : 0;
  const reach = legReach(d) * (1 + 0.0125 * fine);
  const S = p.stance * p.cycle;
  // podrobná postava dosedá o kousek blíž pod tělo, takže pánev při dlouhém kroku klesá méně
  // bříško dosedá kousek před polovinou dráhy opory, aby kotník (za bříškem) dráhu rozdělil souměrně
  const front = S / 2 + d.ballZ * 0.5 - 0.01 * d.height * fine;
  // výška kyčle při dosednutí: plné chodidlo dosáhne s propnutou nohou
  const az = front - d.ballZ - 0.042 * d.height * fine;
  const tdY = d.ankleY + Math.sqrt(Math.max(reach * reach - az * az, 0.01));
  const restY = d.hipY - (0.006 - 0.0035 * fine) * d.height;
  const hTd = Math.min(tdY, restY);
  // krok = polovina cyklu; w = fáze kroku od dosednutí
  const w = (phase * 2) % 1;
  let hy: number;
  {
    // chůze: nejvýš uprostřed opory; u podrobné postavy zůstane pánev nahoře déle, takže je stojná noha skoro propnutá;
    // běh: nejníž uprostřed opory, nejvýš v letu
    const c = Math.abs(Math.cos(Math.PI * w ** (1 + 0.08 * fine)));
    const walk = hTd + (restY - hTd) * (1 - c ** (2 + 0.6 * fine));
    const st = p.stance; // podíl opory v kroku = stance / 0,5
    const sw = Math.min(st * 2, 0.99);
    const run = w < sw ? hTd - 0.03 * d.height * Math.sin((Math.PI * w) / sw) : hTd + 0.035 * d.height * Math.sin((Math.PI * (w - sw)) / (1 - sw));
    hy = lerp(walk, run, p.run);
  }
  const lean = lerp(0.04, 0.2, p.run);
  out.pelvisY = hy - d.hipY;
  out.pelvisZ = 0;
  const r = out.rot;
  r.fill(0);
  // pánev se natáčí s krokem, hrudník proti ní
  const yaw = 0.07 * Math.sin(TAU * phase) * (1 - 0.4 * p.run);
  r[BONE.PELVIS * 3 + 1] = yaw;
  r[BONE.SPINE * 3] = lean * 0.5;
  r[BONE.CHEST * 3] = lean * 0.5;
  r[BONE.CHEST * 3 + 1] = -yaw * 1.6;
  r[BONE.HEAD * 3] = -lean * 0.8;
  r[BONE.HEAD * 3 + 1] = yaw * 0.6;
  const liftH = lerp(0.07 - 0.03 * fine, 0.17, p.run) * d.height;
  for (let side = 0; side < 2; side++) {
    const u = (phase + side * 0.5) % 1;
    let by: number, bz: number, heel: number;
    if (u < p.stance) {
      bz = stanceBall(u, p, front);
      by = 0;
      heel = heelLift(d, hy, 0, bz, reach);
      if (fine) {
        const t = u / p.stance;
        // vpředu se noha natahuje na patu, zvednutí paty patří až k odrazu
        heel = lerp(heel, Math.max(bz > 0 ? 0 : heel, PUSH * smoothstep(0.55, 1, t) ** 1.5) - STRIKE * (1 - smoothstep(0, 0.2, t)), fine);
      }
    } else {
      // švih: z kotníku při odrazu do kotníku při dosednutí (plné chodidlo), oblouk nahoru
      const s = (u - p.stance) / (1 - p.stance);
      const bz0 = stanceBall(p.stance, p, front);
      const heel0 = heelLift(d, hy, 0, bz0, reach);
      const e = (1 - Math.cos(Math.PI * s ** (1 - 0.3 * fine))) / 2;
      bz = lerp(bz0, front, e) - Math.sin(Math.PI * s) * (1 - s) * 0.12 * d.height * p.run;
      by = Math.sin(Math.PI * s) * liftH * (s < 0.5 ? 1 : 0.6 + 0.4 * Math.sin(Math.PI * s));
      heel = heel0 * (1 - e) - 0.12 * Math.sin(Math.PI * s) * (1 - p.run);
      if (fine) heel = lerp(heel, Math.max(heel0, PUSH) * (1 - smoothstep(0, 0.62, s)) - STRIKE * smoothstep(0.55, 0.95, s), fine);
    }
    // zvednutá pata se otáčí kolem bříška, zvednutá špička kolem paty
    const pivot = heel < 0 && fine ? lerp(d.ballZ, d.heelZ, fine) : d.ballZ, [ay, turned] = rotYZ(d.ankleY, -pivot, heel), az2 = turned + pivot - d.ballZ;
    legTo(d, side, hy, 0, by + ay, bz + az2, heel, 0, out);
    // stehno proti natočení pánve (pořadí YXZ): noha kráčí v rovině pohybu, chodidlo v opoře nekmitá do stran
    r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 1] = -yaw;
    if (feet) { feet[side * 2] = by; feet[side * 2 + 1] = bz; }
    // paže proti noze téže strany: noha vpředu (dosednutí) → paže vzadu
    const swing = lerp(0.32, 0.62, p.run) * Math.cos(TAU * u);
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3] = swing - lean;
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3 + 2] = (side ? -1 : 1) * 0.03;
    // předloktí: při chůzi vpředu mírně pokrčené, při běhu ohnuté skoro do pravého úhlu (vpředu méně)
    r[(side ? BONE.R_FOREARM : BONE.L_FOREARM) * 3] = lerp(-0.22 - 0.3 * Math.max(0, -Math.cos(TAU * u)), -1.3 - 0.3 * Math.cos(TAU * u), p.run);
  }
  return out;
}

/**
 * Noha `side` (0 levá, 1 pravá) s kyčlí v (hy, hz) natočenou pánví `pelvisPitch` na kotník (ty, tz); chodidlo
 * s absolutním sklonem `footAbs` (0 = rovně). Zapíše místní úhly stehna, holeně a chodidla.
 */
export function legTo(d: AvatarDims, side: number, hy: number, hz: number, ty: number, tz: number, footAbs: number, pelvisPitch: number, out: PoseOut): void {
  const [th, kn] = twoBoneIK(hy, hz, ty, tz, d.hipY - d.kneeY, d.kneeY - d.ankleY, true);
  const T = side ? BONE.R_THIGH : BONE.L_THIGH;
  out.rot[T * 3] = wrapAngle(th - pelvisPitch);
  out.rot[(T + 1) * 3] = wrapAngle(kn);
  out.rot[(T + 2) * 3] = wrapAngle(footAbs - th - kn);
}

/** poloha ramene (y, z) při posunu a náklonech trupu: pánev `p`, páteř `s`, hrudník `c` (místní úhly) */
export function shoulderPos(d: AvatarDims, pelvisY: number, pelvisZ: number, p: number, s: number, c: number): [number, number] {
  const py = d.hipY + pelvisY, pz = pelvisZ;
  const [sy, sz] = rotYZ(d.beltY - d.hipY, 0, p);
  const [cy, cz] = rotYZ(d.chestY - d.beltY, 0, p + s);
  const [hy, hz] = rotYZ(d.shoulderY - d.chestY, 0, p + s + c);
  return [py + sy + cy + hy, pz + sz + cz + hz];
}

/** paže `side` na úchop (y, z) při daném náklonu trupu (součet úhlů pánev + páteř + hrudník = `torso`) */
function armTo(d: AvatarDims, side: number, sh: [number, number], gy: number, gz: number, torso: number, out: PoseOut): void {
  // dlaň svírá úchop kousek nad zápěstím: cíl = zápěstí
  const [ua, el] = twoBoneIK(sh[0], sh[1], gy + d.handLen * 0.35, gz - d.handLen * 0.1, d.upperArm, d.forearm, false);
  const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
  out.rot[U * 3] = wrapAngle(ua - torso);
  out.rot[(U + 1) * 3] = wrapAngle(el);
}

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (v: Vec3): Vec3 => {
  const m = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / m, v[1] / m, v[2] / m];
};
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function quatFromUnitVectors(from: Vec3, to: Vec3): Quat {
  const d = Math.max(-1, Math.min(1, dot3(from, to)));
  if (d < -0.999999) {
    const axis = norm3(Math.abs(from[0]) < 0.8 ? cross3(from, [1, 0, 0]) : cross3(from, [0, 1, 0]));
    return [axis[0], axis[1], axis[2], 0];
  }
  const c = cross3(from, to), q: Quat = [c[0], c[1], c[2], 1 + d];
  const m = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / m, q[1] / m, q[2] / m, q[3] / m];
}

function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function quatInverse(q: Quat): Quat { return [-q[0], -q[1], -q[2], q[3]]; }

function quatRotate(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]], t = cross3(u, v).map(n => 2 * n) as Vec3;
  const c = cross3(u, t);
  return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]];
}

/** Quaternion → místní Euler XYZ, shodně s kostrou v avatarRig.ts. */
function quatEulerXYZ(q: Quat): [number, number, number] {
  const [x, y, z, w] = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w);
  const m13 = 2 * (x * z + y * w), m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w), m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(clamp1(m13));
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)];
  return [Math.atan2(m32, m22), ey, 0];
}

/** Třírozměrná dvoučlánková IK: loket se ohne za rovinu trupu, dlaň trefí pevný bod na tyči. */
export function armToGrip(d: AvatarDims, side: number, shoulder: Vec3, grip: Vec3, torso: number, bendZ: number, out: PoseOut, bendY = 0, bendOut = 0): void {
  const sign = side ? -1 : 1, upper = d.upperArm, forearm = d.forearm + d.handLen * 0.5;
  const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
  const F = side ? BONE.R_FOREARM : BONE.L_FOREARM;
  if (upper <= 0 && forearm <= 0) {
    out.rot.fill(0, U * 3, U * 3 + 3);
    out.rot.fill(0, F * 3, F * 3 + 3);
    return;
  }
  const delta: Vec3 = [grip[0] - shoulder[0], grip[1] - shoulder[1], grip[2] - shoulder[2]];
  const restDir: Vec3 = norm3([sign * Math.sin(d.armTilt), -Math.cos(d.armTilt), 0]);
  const half = torso / 2, chestQ: Quat = [Math.sin(half), 0, 0, Math.cos(half)];
  if (upper <= 0) {
    // Nulové nadloktí: loket splývá s ramenem, zbývající předloktí míří přímo k úchopu.
    const rawDistance = Math.hypot(delta[0], delta[1], delta[2]);
    const dir = rawDistance > 0 ? norm3(delta) : restDir;
    const upperLocalDir = quatRotate(quatInverse(chestQ), dir);
    const upperQ = quatFromUnitVectors(restDir, upperLocalDir);
    const ue = quatEulerXYZ(upperQ);
    out.rot[U * 3] = ue[0]; out.rot[U * 3 + 1] = ue[1]; out.rot[U * 3 + 2] = ue[2];
    out.rot[F * 3] = 0; out.rot[F * 3 + 1] = 0; out.rot[F * 3 + 2] = 0;
    return;
  }
  const rawDistance = Math.hypot(delta[0], delta[1], delta[2]);
  const distance = Math.min(Math.max(rawDistance, Math.abs(upper - forearm) + 1e-4), (upper + forearm) * 0.99999);
  const dir = norm3(delta);
  const pole: Vec3 = [sign * bendOut, bendY, bendZ];
  let bend = norm3([pole[0] - dir[0] * dot3(pole, dir), pole[1] - dir[1] * dot3(pole, dir), pole[2] - dir[2] * dot3(pole, dir)]);
  if (Math.hypot(...bend) < 1e-5) bend = norm3([1 - dir[0] * dir[0], -dir[0] * dir[1], -dir[0] * dir[2]]);
  const cos = clamp1((upper * upper + distance * distance - forearm * forearm) / (2 * upper * distance));
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  const elbow: Vec3 = [
    shoulder[0] + dir[0] * upper * cos + bend[0] * upper * sin,
    shoulder[1] + dir[1] * upper * cos + bend[1] * upper * sin,
    shoulder[2] + dir[2] * upper * cos + bend[2] * upper * sin,
  ];
  const upperDir = norm3([elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]]);
  const foreDir = norm3([grip[0] - elbow[0], grip[1] - elbow[1], grip[2] - elbow[2]]);
  const upperLocalDir = quatRotate(quatInverse(chestQ), upperDir);
  const upperQ = quatFromUnitVectors(restDir, upperLocalDir);
  const upperWorldQ = quatMul(chestQ, upperQ);
  const foreWorldQ = quatFromUnitVectors(restDir, foreDir);
  const foreLocalQ = quatMul(quatInverse(upperWorldQ), foreWorldQ);
  const ue = quatEulerXYZ(upperQ), fe = quatEulerXYZ(foreLocalQ);
  out.rot[U * 3] = ue[0]; out.rot[U * 3 + 1] = ue[1]; out.rot[U * 3 + 2] = ue[2];
  out.rot[F * 3] = fe[0]; out.rot[F * 3 + 1] = fe[1]; out.rot[F * 3 + 2] = fe[2];
}

/** Noha s kotníkem v bodě `at`, koleno vytočené o `splay` (rad) ven; `hy`, `hz` = kyčel, `footAbs` = sklon chodidla, `footYaw` = jeho pevné vytočení ven (rad). */
export function legToHold(d: AvatarDims, side: number, hy: number, hz: number, at: Vec3, pelvisPitch: number, splay: number, footAbs: number, out: PoseOut, footYaw: number | null = null): void {
  const s = side ? -1 : 1, T = (side ? BONE.R_THIGH : BONE.L_THIGH) * 3, chord: Vec3 = [at[0] - s * d.hipX, at[1] - hy, at[2] - hz];
  // noha v rovině y/z se natočí k cíli a pak kolem spojnice kyčle s kotníkem
  const flat = Math.hypot(chord[1], chord[2]), k = length3(chord) / (flat || 1), planar: Vec3 = [0, chord[1] * k, chord[2] * k];
  const [th, kn] = twoBoneIK(0, 0, planar[1], planar[2], d.hipY - d.kneeY, d.kneeY - d.ankleY, true);
  const dir = unit3(chord), sin = Math.sin(-s * splay / 2);
  const turn = quatMul([dir[0] * sin, dir[1] * sin, dir[2] * sin, Math.cos(splay / 2)], quatFromUnitVectors(unit3(planar), dir));
  const world = quatMul(turn, [Math.sin(th / 2), 0, 0, Math.cos(th / 2)]);
  const [x, y, z, w] = quatMul([-Math.sin(pelvisPitch / 2), 0, 0, Math.cos(pelvisPitch / 2)], world);
  // stehna mají v kostře pořadí otáčení YXZ
  out.rot[T] = Math.asin(clamp1(2 * (x * w - y * z)));
  out.rot[T + 1] = Math.atan2(2 * (x * z + y * w), 1 - 2 * (x * x + y * y));
  out.rot[T + 2] = Math.atan2(2 * (x * y + z * w), 1 - 2 * (x * x + z * z));
  out.rot[T + 3] = wrapAngle(kn);
  out.rot[T + 6] = wrapAngle(footAbs - th - kn);
  if (footYaw === null) return;
  const yaw = s * footYaw / 2, half = footAbs / 2, shin = quatMul(world, [Math.sin(kn / 2), 0, 0, Math.cos(kn / 2)]);
  const foot = quatEulerXYZ(quatMul(quatInverse(shin), quatMul([0, Math.sin(yaw), 0, Math.cos(yaw)], [Math.sin(half), 0, 0, Math.cos(half)])));
  out.rot[T + 6] = foot[0]; out.rot[T + 7] = foot[1]; out.rot[T + 8] = foot[2];
}

/**
 * Climbing stance: each hand and foot reaches its own fixed hold through the same two-bone IK as riding poses.
 * The controller passes measured hold coordinates in the avatar's Y/Z plane; body scale is handled by the caller.
 */
export function climbPose(d: AvatarDims, targets: ClimbPoseTargets, out: PoseOut): PoseOut {
  out.rot.fill(0);
  out.pelvisY = -0.025 * d.height;
  out.pelvisZ = 0.075 * d.height;
  const r = out.rot;
  const pelvis = 0.12, spine = -0.06, chest = 0.08;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine;
  r[BONE.CHEST * 3] = chest;
  r[BONE.HEAD * 3] = -0.1;
  const torso = pelvis + spine + chest;
  const hy = d.hipY + out.pelvisY;
  const hz = out.pelvisZ;
  const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, pelvis, spine, chest);
  for (let side = 0; side < 2; side++) {
    const left = side === 0;
    const hand = left ? targets.leftHand : targets.rightHand;
    const foot = left ? targets.leftFoot : targets.rightFoot;
    const upper = left ? BONE.L_UPPER_ARM : BONE.R_UPPER_ARM;
    const thigh = left ? BONE.L_THIGH : BONE.R_THIGH;
    if (targets.width !== undefined) {
      // ruce i nohy se na okapu míjejí, proto každá drží svůj bok
      const s = left ? 1 : -1;
      armToGrip(d, side, [s * d.shoulderX, sh[0], sh[1]], [s * Math.max(targets.width, 0.04), hand[0], hand[1]], torso, -0.35, out, -1, 0.4);
      legToHold(d, side, hy, hz, [s * Math.max(targets.width, 0.055), foot[0], foot[1]], pelvis, 0.45, -0.12, out);
      continue;
    }
    armTo(d, side, sh, hand[0], hand[1], torso, out);
    r[upper * 3 + 2] = left ? 0.025 : -0.025;
    legTo(d, side, hy, hz, foot[0], foot[1], -0.12, pelvis, out);
    r[thigh * 3 + 1] = left ? 0.12 : -0.12;
  }
  return out;
}

const length3 = (v: Vec3): number => Math.hypot(v[0], v[1], v[2]);
const unit3 = (v: Vec3): Vec3 => {
  const length = length3(v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** Euler XYZ has matrix Rx * Rz when y = 0; orient a hanging arm segment toward a 3D target. */
function armAngles(rest: Vec3, target: Vec3): [number, number] {
  const [x, y, z] = unit3(target), yz = Math.hypot(y, z);
  const pitch = yz < 1e-8 ? 0 : Math.atan2(-z, -y);
  const roll = Math.atan2(-yz, x) - Math.atan2(rest[1], rest[0]);
  return [pitch, roll];
}

/** Inverse of the arm's Euler XYZ rotation (with y = 0). */
function inverseArmRotation(v: Vec3, pitch: number, roll: number): Vec3 {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const y = v[1] * cp + v[2] * sp, z = -v[1] * sp + v[2] * cp;
  return [v[0] * cr + y * sr, -v[0] * sr + y * cr, z];
}

/** Two-bone 3D IK: elbow hangs down and slightly outward, the palm reaches the paddle or oar grip. */
function armToTool(d: AvatarDims, side: number, sh: [number, number], gx: number, gy: number, gz: number,
  torso: number, out: PoseOut): void {
  armToHold(d, side, [(side ? -1 : 1) * d.shoulderX, sh[0], sh[1]], [gx, gy, gz], (v) => {
    const [y, z] = rotYZ(v[1], v[2], -torso);
    return [v[0], y, z];
  }, out);
}

/** Totéž pro libovolně natočený trup: rameno ve skutečné poloze a `toChest` převádí směry do soustavy hrudníku. */
export function armToHold(d: AvatarDims, side: number, shoulder: Vec3, grip: Readonly<Vec3>, toChest: (v: Vec3) => Vec3, out: PoseOut): void {
  const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
  const sideSign = side ? -1 : 1;
  // The hand continues the forearm, so forearm and half a hand form one segment that ends with the palm on the grip.
  const delta: Vec3 = [grip[0] - shoulder[0], grip[1] - shoulder[1], grip[2] - shoulder[2]];
  const distance = length3(delta), direction = unit3(delta), l1 = d.upperArm, l2 = d.forearm + d.handLen * 0.5;
  const targetDistance = Math.max(Math.abs(l1 - l2) + 1e-4, Math.min(l1 + l2 - 1e-4, distance));
  const target: Vec3 = [shoulder[0] + direction[0] * targetDistance, shoulder[1] + direction[1] * targetDistance,
    shoulder[2] + direction[2] * targetDistance];

  const preferred: Vec3 = [sideSign * 0.6, -1, -0.35];
  const projection = dot3(preferred, direction);
  let pole = unit3([preferred[0] - projection * direction[0], preferred[1] - projection * direction[1],
    preferred[2] - projection * direction[2]]);
  if (length3([preferred[0] - projection * direction[0], preferred[1] - projection * direction[1],
    preferred[2] - projection * direction[2]]) < 1e-6) pole = [sideSign, 0, 0];
  const along = (l1 * l1 - l2 * l2 + targetDistance * targetDistance) / (2 * targetDistance);
  const across = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const elbow: Vec3 = [shoulder[0] + direction[0] * along + pole[0] * across,
    shoulder[1] + direction[1] * along + pole[1] * across,
    shoulder[2] + direction[2] * along + pole[2] * across];

  const upperTarget = toChest([elbow[0] - shoulder[0], elbow[1] - shoulder[1], elbow[2] - shoulder[2]]);
  const lowerTarget = toChest([target[0] - elbow[0], target[1] - elbow[1], target[2] - elbow[2]]);
  const upperRest: Vec3 = [sideSign * l1 * Math.sin(d.armTilt), -l1 * Math.cos(d.armTilt), 0];
  const lowerRest: Vec3 = [sideSign * l2 * Math.sin(d.armTilt), -l2 * Math.cos(d.armTilt), 0];
  const [upperX, upperZ] = armAngles(upperRest, upperTarget);
  const lowerLocal = inverseArmRotation(lowerTarget, upperX, upperZ);
  const [lowerX, lowerZ] = armAngles(lowerRest, lowerLocal);
  out.rot[U * 3] = upperX;
  out.rot[U * 3 + 1] = 0;
  out.rot[U * 3 + 2] = upperZ;
  out.rot[(U + 1) * 3] = lowerX;
  out.rot[(U + 1) * 3 + 1] = 0;
  out.rot[(U + 1) * 3 + 2] = lowerZ;
}

// ---------------------------------------------------------------------------------------------------------------
// ostatní stavy

/** stání: chodidla pod kyčlemi, lehké pokrčení, dýchání (t v sekundách) */
export function idlePose(d: AvatarDims, t: number, out: PoseOut): PoseOut {
  out.rot.fill(0);
  const hy = d.hipY - 0.008 * d.height;
  out.pelvisY = hy - d.hipY;
  out.pelvisZ = 0;
  const breath = Math.sin(t * 1.6);
  const r = out.rot;
  r[BONE.SPINE * 3] = 0.01;
  r[BONE.CHEST * 3] = -0.01 + 0.012 * breath;
  r[BONE.HEAD * 3] = 0.02 - 0.012 * breath;
  r[BONE.HEAD * 3 + 1] = 0.12 * Math.sin(t * 0.23) * Math.sin(t * 0.61);
  for (let side = 0; side < 2; side++) {
    const sgn = side ? -1 : 1;
    legTo(d, side, hy, 0, d.ankleY, 0.012 * d.height * (side ? -1 : 1), 0, 0, out);
    // chodidla mírně od sebe špičkami ven
    r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 1] = sgn * 0.12;
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3] = 0.03 + 0.01 * breath;
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3 + 2] = sgn * 0.02;
    r[(side ? BONE.R_FOREARM : BONE.L_FOREARM) * 3] = -0.14;
  }
  return out;
}

/** Czech police hand signals: horizontal arms for Stop / Go, right arm raised for Caution. */
export function policeControlPose(d: AvatarDims, gesture: 'stop' | 'caution' | 'go', t: number, out: PoseOut): PoseOut {
  idlePose(d, t, out);
  const r = out.rot;
  if (gesture === 'caution') {
    // The signal baton is in the right hand, so the right arm rises while the left stays relaxed.
    r[BONE.R_UPPER_ARM * 3 + 2] = -(Math.PI - d.armTilt);
    r[BONE.R_FOREARM * 3] = -0.08;
    r[BONE.HEAD * 3] = -0.025;
    return out;
  }
  // Arms extend horizontally. The officer's body turn changes which traffic axis is released.
  const angle = Math.PI / 2 - d.armTilt;
  r[BONE.L_UPPER_ARM * 3 + 2] = angle;
  r[BONE.R_UPPER_ARM * 3 + 2] = -angle;
  r[BONE.L_FOREARM * 3] = r[BONE.R_FOREARM * 3] = 0;
  return out;
}

/** One controlled right-hand jab; phase is normalized from wind-up to recovery. */
export function punchPose(d: AvatarDims, phase: number, out: PoseOut): PoseOut {
  idlePose(d, 0, out);
  const r = out.rot, p = Math.max(0, Math.min(1, phase));
  let shoulder: number, elbow: number;
  if (p < 0.25) {
    const q = smoothstep(0, 1, p / 0.25);
    shoulder = lerp(-0.52, -0.12, q); elbow = lerp(-1.05, -1.45, q);
  } else if (p < 0.52) {
    const q = smoothstep(0, 1, (p - 0.25) / 0.27);
    shoulder = lerp(-0.12, -1.38, q); elbow = lerp(-1.45, -0.08, q);
  } else {
    const q = smoothstep(0, 1, (p - 0.52) / 0.48);
    shoulder = lerp(-1.38, -0.52, q); elbow = lerp(-0.08, -1.05, q);
  }
  r[BONE.SPINE * 3] = 0.11;
  r[BONE.CHEST * 3] = 0.07;
  r[BONE.HEAD * 3] = -0.06;
  // Left hand stays close to the face; the right arm drives the jab and returns to guard.
  r[BONE.L_UPPER_ARM * 3] = -0.48; r[BONE.L_UPPER_ARM * 3 + 2] = 0.12;
  r[BONE.L_FOREARM * 3] = -1.05;
  r[BONE.R_UPPER_ARM * 3] = shoulder; r[BONE.R_UPPER_ARM * 3 + 2] = -0.05;
  r[BONE.R_FOREARM * 3] = elbow;
  return out;
}

/** Compact two-hand guard; the pose is brief and can be used while moving away. */
export function guardPose(d: AvatarDims, out: PoseOut): PoseOut {
  idlePose(d, 0, out);
  const r = out.rot;
  r[BONE.SPINE * 3] = 0.08;
  r[BONE.HEAD * 3] = -0.08;
  for (const arm of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
    r[arm * 3] = -0.5;
    r[(arm + 1) * 3] = -1.08;
    r[arm * 3 + 2] = arm === BONE.L_UPPER_ARM ? 0.13 : -0.13;
  }
  return out;
}

export type BoxingPose = 'guardBody' | 'guard' | 'jab' | 'cross' | 'hook' | 'uppercut' | 'slip' | 'footwork' | 'refereeSignal';

/** Lehce snížený boxerský postoj: kolena pruží, ruce zůstávají u brady a úder vychází z otočení trupu. */
export function boxingPose(d: AvatarDims, t: number, move: BoxingPose, out: PoseOut, moveTime = 0): PoseOut {
  idlePose(d, t, out);
  if (move === 'refereeSignal') {
    out.rot[BONE.R_UPPER_ARM * 3 + 2] = -(Math.PI - d.armTilt);
    out.rot[BONE.R_FOREARM * 3] = -.08;
    return out;
  }
  const r = out.rot, h = d.height;
  const attack = move === 'jab' || move === 'cross' || move === 'hook' || move === 'uppercut';
  const strike = attack ? Math.sin(Math.PI * Math.min(1, Math.max(0, moveTime / BOXING_PUNCH_SECONDS))) : 0;
  const slip = move === 'slip' ? Math.min(1, Math.max(0, moveTime / .1)) : 0;
  out.pelvisY -= h * (.045 + .04 * slip);
  out.pelvisZ += h * .025 * slip;
  r[BONE.PELVIS * 3] = .035 + .018 * Math.sin(t * 2.4);
  r[BONE.PELVIS * 3 + 1] = .08 * Math.sin(t * 1.1);
  r[BONE.SPINE * 3] = .055;
  r[BONE.CHEST * 3] = -.025;
  r[BONE.HEAD * 3] = -.06;
  for (const [thigh, side] of [[BONE.L_THIGH,0],[BONE.R_THIGH,1]] as const) {
    legTo(d, side, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY, .012 * h * (side ? -1 : 1), 0, r[BONE.PELVIS * 3], out);
    r[thigh * 3 + 1] = side ? -.16 : .16;
  }
  const torso = r[BONE.PELVIS * 3] + r[BONE.SPINE * 3] + r[BONE.CHEST * 3];
  const left = shoulderPos(d, out.pelvisY, out.pelvisZ, r[0], r[3], r[6]);
  const right = shoulderPos(d, out.pelvisY, out.pelvisZ, r[0], r[3], r[6]);
  // Palm centres in front of the chin (or abdomen), with a stable elbow pole behind the hands.
  const guardY = d.shoulderY + out.pelvisY + (move === 'guardBody' ? -.22 : .035) * h;
  const guardL: Vec3 = [.07*h, guardY, left[1] + .20*h];
  const guardR: Vec3 = [-.07*h, guardY, right[1] + .15*h];
  let targetL: Vec3 = guardL, targetR: Vec3 = guardR;
  const toward = (from: Vec3, to: Vec3): Vec3 => [lerp(from[0], to[0], strike), lerp(from[1], to[1], strike), lerp(from[2], to[2], strike)];
  const reachable = (sh: Vec3, target: Vec3): Vec3 => {
    const delta: Vec3 = [target[0] - sh[0], target[1] - sh[1], target[2] - sh[2]];
    const len = Math.hypot(...delta);
    const ratio = len > 0 ? Math.min(1, (d.upperArm + d.forearm + d.handLen * .5) * .995 / len) : 0;
    return [sh[0] + delta[0] * ratio, sh[1] + delta[1] * ratio, sh[2] + delta[2] * ratio];
  };
  if (move === 'jab') targetL = toward(guardL, reachable([d.shoulderX, left[0], left[1]], [0, guardY, left[1] + .53*h]));
  else if (move === 'cross') targetR = toward(guardR, reachable([-d.shoulderX, right[0], right[1]], [0, guardY, right[1] + .55*h]));
  else if (move === 'hook') targetL = toward(guardL, reachable([d.shoulderX, left[0], left[1]], [0, guardY, left[1] + .42*h]));
  else if (move === 'uppercut') targetL = toward(guardL, reachable([d.shoulderX, left[0], left[1]], [0, guardY + .1*h, left[1] + .38*h]));
  else if (move === 'slip') { r[BONE.SPINE * 3 + 2] = .09 * slip; r[BONE.HEAD * 3 + 2] = -.08 * slip; }
  else if (move === 'footwork') r[BONE.PELVIS * 3] -= .025;
  armToGrip(d, 0, [d.shoulderX, left[0], left[1]], targetL, torso, 0, out, -1);
  armToGrip(d, 1, [-d.shoulderX, right[0], right[1]], targetR, torso, 0, out, -1);
  r[BONE.CHEST * 3 + 1] = (move === 'cross' ? -.2 : .2) * strike;
  return out;
}

/** Nízký postoj na ledě: střídavý odraz do stran, druhá noha zůstává na ledě. */
export function iceSkatePose(d: AvatarDims, phase: number, move: number, out: PoseOut): PoseOut {
  const sway = Math.sin(phase) * move;
  out.rot.fill(0);
  out.pelvisY = -d.height * (0.035 + move * 0.022);
  out.pelvisZ = -d.height * 0.037;
  const r = out.rot;
  r[BONE.SPINE * 3] = 0.28;
  r[BONE.SPINE * 3 + 2] = 0.16 * sway;
  r[BONE.HEAD * 3] = -0.22;
  for (let side = 0; side < 2; side++) {
    const sign = side ? -1 : 1, push = Math.max(0, sway * sign);
    legTo(d, side, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY + d.height * 0.029 * push,
      sign * d.height * 0.09 * push, 0, 0, out);
    r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 2] = sign * (0.025 + 0.16 * push);
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3] = -0.32 - 0.25 * sway * sign;
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3 + 2] = sign * 0.25;
    r[(side ? BONE.R_FOREARM : BONE.L_FOREARM) * 3] = -0.36;
  }
  return out;
}

/** skok / pád: kolena přitažená, paže nahoře */
export function airPose(d: AvatarDims, out: PoseOut): PoseOut {
  out.rot.fill(0);
  out.pelvisY = 0;
  out.pelvisZ = 0;
  const r = out.rot;
  r[BONE.SPINE * 3] = 0.08;
  r[BONE.HEAD * 3] = -0.1;
  r[BONE.L_THIGH * 3] = -0.75; r[BONE.L_SHIN * 3] = 1.25; r[BONE.L_FOOT * 3] = 0.25;
  r[BONE.R_THIGH * 3] = -0.15; r[BONE.R_SHIN * 3] = 0.75; r[BONE.R_FOOT * 3] = 0.35;
  r[BONE.L_UPPER_ARM * 3] = -1.1; r[BONE.L_FOREARM * 3] = -0.6; r[BONE.L_UPPER_ARM * 3 + 2] = 0.35;
  r[BONE.R_UPPER_ARM * 3] = -0.4; r[BONE.R_FOREARM * 3] = -0.7; r[BONE.R_UPPER_ARM * 3 + 2] = -0.45;
  void d;
  return out;
}

/** Volný pád: rozpažení a pokrčené nohy; pod vrchlíkem svislý vis s rukama u řídicích šňůr. */
export function skydivePose(open: boolean, out: PoseOut): PoseOut {
  out.rot.fill(0);
  out.pelvisY = 0;
  out.pelvisZ = 0;
  const r = out.rot;
  r[BONE.HEAD * 3] = open ? 0.12 : -0.32;
  r[BONE.L_THIGH * 3] = r[BONE.R_THIGH * 3] = open ? -0.3 : -0.14;
  r[BONE.L_SHIN * 3] = r[BONE.R_SHIN * 3] = open ? 0.4 : 0.85;
  r[BONE.L_UPPER_ARM * 3] = r[BONE.R_UPPER_ARM * 3] = open ? -2.72 : -0.2; // pod vrchlíkem je na řidičky dovede canopyPose
  r[BONE.L_UPPER_ARM * 3 + 2] = open ? 0.12 : 1.3;
  r[BONE.R_UPPER_ARM * 3 + 2] = -r[BONE.L_UPPER_ARM * 3 + 2];
  r[BONE.L_FOREARM * 3] = r[BONE.R_FOREARM * 3] = open ? -0.3 : -0.8;
  return out;
}

/** Standing in the safety basket: hands near the rails and knees slightly relaxed. */
export function bungeePlatformPose(d: AvatarDims, t: number, out: PoseOut): PoseOut {
  idlePose(d, t, out);
  const r = out.rot;
  r[BONE.SPINE * 3] = 0.08;
  // Reach the front rail with both hands, elbows slightly bent, while keeping feet planted.
  r[BONE.L_UPPER_ARM * 3] = r[BONE.R_UPPER_ARM * 3] = -0.9;
  r[BONE.L_UPPER_ARM * 3 + 2] = 0.16;
  r[BONE.R_UPPER_ARM * 3 + 2] = -0.16;
  r[BONE.L_FOREARM * 3] = r[BONE.R_FOREARM * 3] = -0.62;
  r[BONE.L_THIGH * 3] = r[BONE.R_THIGH * 3] = -0.06;
  return out;
}

/** Podíly póz skoku na laně (součet 1): stoj na hraně, dřep, odraz, let, protažení na konci lana, volné zhoupnutí. */
export interface BungeePose { stand: number; crouch: number; push: number; fly: number; stretch: number; hang: number }

/** Skok na laně: vážený průměr póz, takže přechody mezi fázemi jsou plynulé. Náklon celého těla řídí `Bungee`. */
export function bungeePose(d: AvatarDims, w: BungeePose, t: number, out: PoseOut): PoseOut {
  out.rot.fill(0);
  out.pelvisY = 0;
  out.pelvisZ = 0;
  const r = out.rot, { stand, crouch, push, fly, stretch, hang } = w, sway = Math.sin(t * 1.9);
  r[BONE.SPINE * 3] = 0.03 * stand + 0.42 * crouch - 0.05 * push - 0.14 * fly - 0.12 * stretch + (0.06 + 0.03 * sway) * hang;
  r[BONE.CHEST * 3] = 0.12 * crouch - 0.08 * push - 0.12 * fly - 0.1 * stretch;
  r[BONE.HEAD * 3] = 0.12 * stand - 0.35 * crouch - 0.15 * push - 0.42 * fly - 0.3 * stretch - 0.05 * hang;
  // dřep s celými chodidly na podlaze: kotník zůstane pod kyčlí
  const thigh = d.hipY - d.kneeY, shin = d.kneeY - d.ankleY, bend = 0.75 * crouch, back = Math.asin(thigh * Math.sin(bend) / shin);
  out.pelvisY = -thigh * (1 - Math.cos(bend)) - shin * (1 - Math.cos(back));
  for (const side of [0, 1]) {
    const s = side ? -1 : 1, arm = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM, fore = side ? BONE.R_FOREARM : BONE.L_FOREARM;
    const leg = side ? BONE.R_THIGH : BONE.L_THIGH, calf = side ? BONE.R_SHIN : BONE.L_SHIN, foot = side ? BONE.R_FOOT : BONE.L_FOOT;
    r[arm * 3] = -0.1 * stand + 0.75 * crouch - 1.25 * push - 0.1 * fly - 0.2 * stretch - (0.55 + 0.06 * s * sway) * hang;
    r[arm * 3 + 2] = s * (0.3 * stand + 0.25 * crouch + 0.95 * push + 1.42 * fly + 0.75 * stretch + 0.42 * hang);
    r[fore * 3] = -0.3 * stand - 0.45 * crouch - 0.2 * push - 0.12 * fly - 0.16 * stretch - 1.2 * hang;
    // odrazová noha zůstává vzadu, v houpání nohy volně visí
    r[leg * 3] = -bend + (side ? 0.3 : -0.35) * push + 0.12 * fly + 0.03 * stretch - (0.36 + 0.07 * s * sway) * hang;
    r[leg * 3 + 2] = s * (0.05 * fly + 0.03 * hang);
    r[calf * 3] = bend + back + (side ? 0.12 : 0.6) * push + (side ? 0.12 : 0.28) * fly + 0.05 * stretch + (0.62 - 0.08 * s * sway) * hang;
    r[foot * 3] = -back + 0.6 * push + 0.75 * fly + 0.7 * stretch + 0.35 * hang;
  }
  return out;
}

/**
 * Plavání: v klidu šlapání vody (trup svisle, paže kreslí před sebou), v pohybu prsa (trup v předklonu, záběr
 * paží do stran, žabí kop). `t` = čas v s, `move` 0..1 podle rychlosti.
 */
/** Side profile of a tucked or piked salto and the streamlined entry. */
export function springboardPose(rotation: number, form: 'straight' | 'tuck' | 'pike', out: PoseOut): void {
  out.pelvisY = 0;
  out.pelvisZ = 0;
  const r = out.rot;
  r.fill(0);
  r[BONE.PELVIS * 3] = rotation;
  r[BONE.SPINE * 3] = form === 'straight' ? 0 : 0.3;
  for (const thigh of [BONE.L_THIGH, BONE.R_THIGH]) {
    r[thigh * 3] = form === 'tuck' ? -1.32 : form === 'pike' ? -1.1 : 0;
    r[(thigh + 1) * 3] = form === 'tuck' ? 1.65 : 0.06;
    r[(thigh + 2) * 3] = -0.23;
  }
  for (const upper of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
    r[upper * 3] = form === 'straight' ? -Math.PI : -0.84;
    r[(upper + 1) * 3] = form === 'straight' ? 0 : -0.38;
  }
}

/** Front crawl. Alternate an underwater pull and a bent-elbow recovery. */
export function crawlPose(t: number, out: PoseOut): void {
  const phase = t * Math.PI * 2 / 1.15;
  const r = out.rot;
  r.fill(0);
  out.pelvisY = 0.025 * Math.sin(2 * phase);
  out.pelvisZ = 0;
  r[BONE.PELVIS * 3] = 1.54;
  r[BONE.CHEST * 3 + 1] = Math.sin(phase) * 0.22;
  r[BONE.HEAD * 3] = -0.46;
  r[BONE.HEAD * 3 + 1] = 0.42 * Math.max(0, Math.sin(phase));
  for (let side = 0; side < 2; side++) {
    const upper = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
    const thigh = side ? BONE.R_THIGH : BONE.L_THIGH;
    const a = phase + side * Math.PI;
    const recovery = Math.max(0, Math.sin(a));
    r[upper * 3] = -a % (Math.PI * 2);
    r[upper * 3 + 2] = (side ? -1 : 1) * (0.13 + 0.42 * recovery);
    r[(upper + 1) * 3] = -0.22 - 0.9 * recovery;
    r[thigh * 3] = 0.18 * Math.sin(3 * a);
    r[(thigh + 1) * 3] = 0.1 + 0.28 * Math.max(0, Math.cos(3 * a));
    r[(thigh + 2) * 3] = -0.42;
  }
}

export function swimPose(d: AvatarDims, t: number, move: number, out: PoseOut): PoseOut {
  out.rot.fill(0);
  const r = out.rot;
  // prsa: cyklus 1,3 s
  const c = (t / 1.3) % 1;
  // paže: 0–0,4 záběr (z předpažení do upažení), 0,4–0,6 přitažení k hrudi, 0,6–1 vypnutí vpřed
  let ua: number, abd: number, fa: number;
  if (c < 0.4) { const s = c / 0.4; ua = lerp(-2.7, -1.5, s); abd = lerp(0.15, 1.0, s); fa = lerp(0, -0.6, s); }
  else if (c < 0.6) { const s = (c - 0.4) / 0.2; ua = lerp(-1.5, -1.0, s); abd = lerp(1.0, 0.25, s); fa = lerp(-0.6, -2.1, s); }
  else { const s = (c - 0.6) / 0.4; ua = lerp(-1.0, -2.7, s); abd = 0.15 + 0.1 * (1 - s); fa = lerp(-2.1, 0, s); }
  // nohy: 0–0,5 přitažení (paty k hýždím), 0,5–0,7 kop do stran, pak splývání
  let th: number, kn: number, spread: number;
  if (c < 0.5) { const s = c / 0.5; th = lerp(0, -0.45, s); kn = lerp(0.05, 1.7, s); spread = lerp(0, 0.35, s); }
  else if (c < 0.7) { const s = (c - 0.5) / 0.2; th = lerp(-0.45, 0, s); kn = lerp(1.7, 0.05, s); spread = lerp(0.35, 0.5, s) * (1 - s); }
  else { th = 0; kn = 0.05; spread = 0; }
  // šlapání vody: pomalé kreslení rukama a šlapání nohama
  const q = t * 3.2;
  const tUa = -0.85 + 0.15 * Math.sin(q), tAbd = 0.4 + 0.3 * Math.sin(q), tFa = -0.75 - 0.15 * Math.sin(q);
  const pitch = lerp(0.12, 1.05, move);
  out.pelvisY = lerp(0, 0.12 * d.height, move);
  out.pelvisZ = 0;
  r[BONE.PELVIS * 3] = pitch;
  r[BONE.HEAD * 3] = -pitch * 0.85;
  r[BONE.SPINE * 3] = lerp(0, -0.1, move);
  for (let side = 0; side < 2; side++) {
    const sgn = side ? -1 : 1;
    const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM, T = side ? BONE.R_THIGH : BONE.L_THIGH;
    const tq = q + side * Math.PI;
    r[U * 3] = lerp(tUa, ua, move);
    r[U * 3 + 2] = sgn * lerp(tAbd, abd, move);
    r[(U + 1) * 3] = lerp(tFa, fa, move);
    r[T * 3] = lerp(-0.45 + 0.35 * Math.sin(tq), th, move);
    r[T * 3 + 2] = sgn * lerp(0.06, spread, move);
    r[(T + 1) * 3] = lerp(0.95 + 0.45 * Math.sin(tq + 1.2), kn, move);
    r[(T + 2) * 3] = lerp(0.3, 0.9, move);
  }
  return out;
}

/** Pomalý opakovaný cvik; fáze 0 = dolní poloha, 0,5 = horní. Úchyty se řeší v inverzní kinematice. */
export function fitnessPose(d: AvatarDims, kind: 'pullup' | 'dip' | 'bench', phase: number, out: PoseOut, rig: FitnessPoseRig = {}): PoseOut {
  const rep = (1 - Math.cos(TAU * phase)) / 2;
  const r = out.rot;
  r.fill(0);
  out.pelvisZ = 0;
  const ground = rig.groundY ?? 0;
  if (kind === 'pullup') {
    const barY = rig.barY ?? 2.06;
    const top = barY - d.shoulderY + 0.02;
    const bottom = Math.max(-d.hipY + 0.08, top - 0.62);
    out.pelvisY = lerp(bottom, top, rep);
    const pelvis = 0, spine = 0.02, chest = -0.02, torso = pelvis + spine + chest;
    r[BONE.PELVIS * 3] = pelvis;
    r[BONE.SPINE * 3] = spine;
    r[BONE.CHEST * 3] = chest;
    r[BONE.HEAD * 3] = -torso;
    const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, pelvis, spine, chest);
    const half = rig.gripHalfWidth ?? Math.max(0.2, d.shoulderX * 1.2), gz = rig.gripZ ?? 0;
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1;
      armToGrip(d, side, [sign * d.shoulderX, sh[0], sh[1]], [sign * half, barY, gz], torso, -1, out);
    }
    // Při dosedu zůstávají obě chodidla nad zemí. Nízká hrazda znamená hlubší dřep a přitažená kolena.
    const hipY = d.hipY + out.pelvisY;
    const reach = (d.hipY - d.ankleY) * 0.93;
    const low = Math.max(0, Math.min(1, (1.85 - barY) / 0.75));
    const clearance = Math.max(0.15, hipY - (ground + d.ankleY) - reach) + low * 0.12;
    const ankleY = ground + d.ankleY + clearance, ankleZ = 0.08 + 0.28 * low;
    for (let side = 0; side < 2; side++) {
      legTo(d, side, hipY, 0, ankleY, ankleZ, 0, pelvis, out);
      r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 2] = (side ? -1 : 1) * (0.035 + low * 0.04);
    }
  } else if (kind === 'dip') {
    const barY = rig.barY ?? 1.02;
    const half = rig.gripHalfWidth ?? 0.5;
    // Horní poloha téměř propne lokty; dole je vzdálenost rameno–dlaň odmocnina součtu délek článků,
    // takže loket svírá pravý úhel. Tyče jsou od sebe dost daleko i pro bezpečný průchod těla.
    const horizontal = Math.max(0.1, half - d.shoulderX);
    const l1 = d.upperArm, l2 = d.forearm + d.handLen * 0.5;
    const elbowReach = Math.sqrt(l1 * l1 + l2 * l2);
    const bottomShoulder = barY + Math.sqrt(Math.max(0, elbowReach * elbowReach - horizontal * horizontal));
    const topShoulder = barY + Math.sqrt(Math.max(0, (l1 + l2 - 0.035) ** 2 - horizontal * horizontal));
    const bottom = bottomShoulder - d.shoulderY;
    const top = topShoulder - d.shoulderY;
    out.pelvisY = lerp(bottom, top, rep);
    const pelvis = 0, spine = 0.02, chest = 0, torso = pelvis + spine + chest;
    r[BONE.PELVIS * 3] = pelvis;
    r[BONE.SPINE * 3] = spine;
    r[BONE.HEAD * 3] = -0.05;
    const sh = shoulderPos(d, out.pelvisY, 0, pelvis, spine, chest);
    const gz = rig.gripZ ?? 0;
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1;
      armToGrip(d, side, [sign * d.shoulderX, sh[0], sh[1]], [sign * half, barY, gz], torso, -1, out);
    }
    const hipY = d.hipY + out.pelvisY;
    const reach = (d.hipY - d.ankleY) * 0.93;
    const clearance = Math.max(0.15, hipY - (ground + d.ankleY) - reach);
    for (let side = 0; side < 2; side++) {
      legTo(d, side, hipY, 0, ground + d.ankleY + clearance, 0.18, 0, pelvis, out);
      r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 2] = (side ? -1 : 1) * 0.045;
    }
  } else {
    // Horní plocha gumové desky je y = 0,5625 m. Střed trupu je o tloušťku zad nad ní;
    // v dolní poloze leží pánev i záda na desce, v horní se hrudník zvedne.
    const surface = rig.surfaceY ?? 0.5625;
    const pelvis = -Math.PI / 2 + 0.52 * rep;
    const spine = 0.015 + 0.24 * rep, chest = 0.025 * rep, torso = pelvis + spine + chest;
    out.pelvisY = surface + 0.12 - d.hipY;
    r[BONE.PELVIS * 3] = pelvis;
    r[BONE.SPINE * 3] = spine;
    r[BONE.CHEST * 3] = chest;
    r[BONE.HEAD * 3] = -torso * 0.72;
    for (let side = 0; side < 2; side++) {
      const sign = side ? -1 : 1;
      const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
      r[U * 3] = -1.35 - 0.16 * rep;
      r[U * 3 + 2] = sign * 0.15;
      r[(U + 1) * 3] = -0.9;
      const hipY = d.hipY + out.pelvisY;
      legTo(d, side, hipY, 0, ground + d.ankleY, 0.31, 0, pelvis, out);
    }
  }
  return out;
}

/** nejmenší náklon pánve, při kterém sedící dosáhne oběma rukama na pult; plynulý, i když se páka hýbe */
function deskLean(d: AvatarDims, hands: readonly [HandGrip, HandGrip], back: number, out: PoseOut): number {
  const arm = (d.upperArm + d.forearm + d.handLen * 0.5) * 0.93;
  const short = (lean: number): boolean => {
    const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, lean, 0, 0.02);
    return hands.some((g, side) => Math.hypot(g.at[0] - (side ? -1 : 1) * d.shoulderX, g.at[1] - sh[0], g.at[2] - sh[1]) > arm);
  };
  if (!short(back)) return back;
  let lo = back, hi = 0.35;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (short(m)) lo = m; else hi = m; }
  return hi;
}

/**
 * Jízda: sezení na sedle v počátku (kolo, šlapadlo, sedačka lanovky) nebo stání na stupátku (koloběžka).
 * `crank` = úhel kliky (rad), nohy šlapou po kružnici kolem středu kliky; ruce na řídítkách (`grip`) nebo stehnech.
 */
export function ridePose(d: AvatarDims, state: 'bike' | 'scooter' | 'pedalo' | 'sit', rig: RideRig, crank: number, t: number, out: PoseOut): PoseOut {
  out.rot.fill(0);
  const r = out.rot;
  const standing = state === 'scooter';
  // kyčel nad sedákem (sedací kosti ~6 % výšky pod kyčelním kloubem); na koloběžce mírně pokrčená kolena
  const hy = standing ? d.hipY - 0.03 * d.height : 0.06 * d.height;
  const hz = standing ? -0.02 * d.height : 0;
  out.pelvisY = hy - d.hipY;
  out.pelvisZ = hz;
  // trup: na kole předklon k řídítkům, na koloběžce mírný, v sedačce a na šlapadle opřený
  const pelvis = state === 'bike' ? 0.22 : standing ? 0.08 : rig.hands ? deskLean(d, rig.hands, -(rig.recline ?? 0), out) : -(rig.recline ?? 0);
  const spine = state === 'bike' ? 0.2 : standing ? 0.14 : 0;
  const chest = state === 'bike' ? 0.08 : standing ? 0.05 : 0.02;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine;
  r[BONE.CHEST * 3] = chest + 0.008 * Math.sin(t * 1.6);
  r[BONE.HEAD * 3] = -(pelvis + spine + chest) * 0.85;
  const torso = pelvis + spine + chest;
  const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, pelvis, spine, chest);
  for (let side = 0; side < 2; side++) {
    const sgn = side ? -1 : 1;
    // nohy
    if (rig.crank) {
      const a = crank + side * Math.PI;
      const py = rig.crank[0] + Math.sin(a) * rig.crankR, pz = rig.crank[1] + Math.cos(a) * rig.crankR;
      // bříško na pedálu, chodidlo mírně špičkou dolů (víc dole za klikou)
      const foot = 0.15 + 0.2 * Math.max(0, -Math.cos(a));
      const [ay, az] = rotYZ(d.ankleY, -d.ballZ, foot);
      legTo(d, side, hy, hz, py + ay, pz + az, foot, pelvis, out);
    } else if (rig.footwell) {
      const [floorY, z] = rig.footwell;
      legTo(d, side, hy, hz, floorY + d.ankleY, z, 0, pelvis, out);
    } else if (standing) {
      // přední levá, zadní pravá noha
      legTo(d, side, hy, hz, d.ankleY, side ? -0.15 * d.height / 1.75 : 0.14 * d.height / 1.75, 0, pelvis, out);
      r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 1] = sgn * (side ? 0.25 : 0.05);
    } else {
      // sezení bez pedálů: stehna vodorovně, bérce svisle dolů, chodidla rovně
      const th = -Math.PI / 2 + 0.08, kn = Math.PI / 2 - 0.08 + 0.1;
      const T = side ? BONE.R_THIGH : BONE.L_THIGH;
      r[T * 3] = th - pelvis;
      r[T * 3 + 2] = sgn * 0.05;
      r[(T + 1) * 3] = kn + 0.06 * Math.sin(t * 0.9 + side * 2);
      r[(T + 2) * 3] = -(th + kn);
    }
    // ruce
    const U = side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM;
    if (rig.wheelGrip) {
      const [halfWidth, y, z] = rig.wheelGrip;
      // za volantem lokty visí: blízký volant ve výšce ramen by je při ohybu dozadu zvedl nad hlavu
      const bend = state === 'sit' ? [-0.35, -1, 0.3] as const : [-1, 0, 0] as const;
      if (rig.wheelRim) {
        const at = rimPoint(rig.wheelRim, side);
        armToGrip(d, side, [sgn * d.shoulderX, sh[0], sh[1]], [at[0], y + at[1], z + at[2]], torso, bend[0], out, bend[1], bend[2]);
        continue;
      }
      armToGrip(d, side, [sgn * d.shoulderX, sh[0], sh[1]], [sgn * halfWidth, y, z], torso, bend[0], out, bend[1], bend[2]);
      continue;
    }
    if (rig.hands) {
      armToGrip(d, side, [sgn * d.shoulderX, sh[0], sh[1]], rig.hands[side].at, torso, -1, out);
      continue;
    }
    if (rig.grip && rig.bar) {
      const { half, turn, behind } = rig.bar, c = Math.cos(turn), s = Math.sin(turn);
      armToGrip(d, side, [sgn * d.shoulderX, sh[0], sh[1]], [sgn * half * c - behind * s, rig.grip[0], rig.grip[1] - sgn * half * s + behind * (1 - c)], torso, -0.4, out, -1, 0.35);
      continue;
    }
    if (rig.grip) armTo(d, side, sh, rig.grip[0], rig.grip[1], torso, out);
    else {
      // dlaně na stehnech
      r[U * 3] = -0.55 - torso;
      r[(U + 1) * 3] = -0.75;
    }
    r[U * 3 + 2] = sgn * 0.02;
  }
  return out;
}

/** Odpočinek na lehátku: pánev v počátku jako u `sit`, záda na opěradle zvednutém 0,72 rad, nohy natažené k +z. */
export function loungePose(d: AvatarDims, t: number, out: PoseOut): PoseOut {
  ridePose(d, 'sit', { crank: null, crankR: 0, grip: null, recline: 0.68 }, 0, t, out);
  const r = out.rot;
  r[BONE.SPINE * 3] = -0.17;
  r[BONE.HEAD * 3] = 0.38;
  for (let side = 0; side < 2; side++) {
    const T = (side ? BONE.R_THIGH : BONE.L_THIGH) * 3, U = (side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3;
    r[T] = -1.5 + 0.68; r[T + 1] = (side ? -1 : 1) * 0.06; r[T + 3] = 0.05; r[T + 6] = 0.35;
    r[U] = -0.05; r[U + 2] = (side ? -1 : 1) * 0.1; r[U + 3] = -0.3;
  }
  return out;
}

/** Sed na nízkých saních, počátek na sedáku. Chodidla vepředu u lyžin. */
export function sledPose(d: AvatarDims, out: PoseOut): PoseOut {
  const hy = 0.06 * d.height;
  out.pelvisY = hy - d.hipY;
  out.pelvisZ = 0;
  out.rot.fill(0);
  const pelvis = -0.07, spine = 0.18, chest = 0.08;
  const r = out.rot;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine;
  r[BONE.CHEST * 3] = chest;
  r[BONE.HEAD * 3] = -0.16;
  const sh = shoulderPos(d, out.pelvisY, 0, pelvis, spine, chest);
  for (let side = 0; side < 2; side++) {
    legTo(d, side, hy, 0, d.ankleY - 0.19, 0.57 * d.height / 1.75, -0.08, pelvis, out);
    const T = side ? BONE.R_THIGH : BONE.L_THIGH;
    r[T * 3 + 2] = (side ? -1 : 1) * 0.09;
    armTo(d, side, sh, 0.17, 0.36, pelvis + spine + chest, out);
  }
  return out;
}

export type SkiState = 'skiClassic' | 'skiDouble' | 'skiDownhill' | 'skiPlow';

/** Klasický krok: posun nohy vpřed a zpět, dráha jednoho cyklu (podíl výšky, viz SKI_CYCLE v skiMotion.ts) a půlka odrazu (část cyklu). */
const STRIDE = 0.15, STRIDE_CYCLE = 1.03, KICK = 0.085;
/**
 * Noha při klasickém kroku, `side` 0 levá: `z` je posun lyže proti tělu (podíl výšky), `heel` sklon chodidla se zvednutou patou.
 * Jde křížem proti ruce téže strany (skiGrips). Vpředu lyže nese a klouže s tělem, při odrazu stojí na sněhu a tělo ji
 * předjíždí, opačná hůl je v tu chvíli zapíchnutá; pata se zvedne až vzadu a noha se odlehčená vrátí dopředu.
 */
export function skiStride(phase: number, side: number): { z: number; heel: number } {
  const u = (((phase + 0.25 + side * 0.5) % 1) + 1) % 1, heel = 0.65 * smoothstep(0.25, 0.42, u) * (1 - smoothstep(0.5, 0.74, u));
  if (u >= 0.5) return { z: -STRIDE * Math.cos(TAU * (u - 0.5)), heel };
  const v = 0.25 - u, slide = STRIDE - KICK * STRIDE_CYCLE, k = Math.max(0, (0.25 - Math.abs(v)) / (0.25 - KICK));
  return { z: Math.abs(v) <= KICK ? v * STRIDE_CYCLE : Math.sign(v) * (STRIDE - slide * k ** (STRIDE_CYCLE * (0.25 - KICK) / slide)), heel };
}

/**
 * Úchopy madel holí: `tips` = hroty levé a pravé hole v souřadnicích pózy. Dlaň jde na madlo zboku, prsty kolem něj dopředu
 * a kolmo na hůl; bez hrotů hůl stojí svisle.
 */
export function skiGrips(d: AvatarDims, state: SkiState, phase: number, tips: readonly [Vec3, Vec3] | null = null): [HandGrip, HandGrip] {
  const h = d.height, wave = Math.max(0, Math.sin(TAU * phase));
  const hand = (side: number): HandGrip => {
    const sign = side ? -1 : 1;
    let y = d.shoulderY - 0.24 * h, z = 0.24 * h;
    if (state === 'skiDownhill') { y -= 0.02 * h; z = 0.2 * h; }
    else if (state === 'skiPlow') { y += 0.025 * h; z = 0.31 * h; }
    else if (state === 'skiDouble') { y -= wave * 0.045 * h; z += wave * 0.11 * h; } // dál už zápěstí kolmo na hůl nedosáhne
    else z += Math.sin(TAU * phase + side * Math.PI) * 0.075 * h;
    const at: Vec3 = [sign * (d.shoulderX + 0.03 * h), y, z], tip = tips?.[side];
    const axis: Vec3 = tip ? norm3([at[0] - tip[0], at[1] - tip[1], at[2] - tip[2]]) : [0, 1, 0];
    const palm = norm3([-sign + sign * axis[0] * axis[0], sign * axis[0] * axis[1], sign * axis[0] * axis[2]]);
    const fingers = cross3(axis, palm);
    return { at, fingers: [fingers[0] * sign, fingers[1] * sign, fingers[2] * sign], palm, curl: 0.95 };
  };
  return [hand(0), hand(1)];
}

/**
 * Postoj na běžkách; ruce drží madla v `grips`, hole kreslí Skiing.ts od dlaní ke sněhu. `feet` = o kolik je sníh pod levou
 * a pravou lyží výš než pod středem těla (na kraji cesty je jedna lyže níž). `swing` = rozsah klasického kroku, vstoje 0.
 */
export function skiPose(d: AvatarDims, state: SkiState, phase: number, out: PoseOut, grips: readonly [HandGrip, HandGrip] = skiGrips(d, state, phase), feet: readonly [number, number] = [0, 0], swing = 1): PoseOut {
  const r = out.rot;
  r.fill(0);
  const downhill = state === 'skiDownhill', plow = state === 'skiPlow', double = state === 'skiDouble';
  const wave = Math.sin(TAU * phase);
  out.pelvisY = Math.min(0, feet[0], feet[1]) - d.height * (downhill ? 0.074 : plow ? 0.092 : 0.055);
  out.pelvisZ = -d.height * (downhill ? 0.055 : 0.035);
  const pelvis = downhill ? 0.03 : -0.015;
  const spine = downhill ? 0.42 : plow ? 0.28 : double ? 0.25 + Math.max(0, wave) * 0.18 : 0.31;
  const chest = -0.025;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine;
  r[BONE.CHEST * 3] = chest;
  r[BONE.HEAD * 3] = -spine * 0.72;
  const hipY = d.hipY + out.pelvisY, ankleY = d.ankleY;

  for (let side = 0; side < 2; side++) {
    const sign = side ? -1 : 1;
    if (state === 'skiClassic') {
      // špička zůstává ve vázání, pata se zvedá kolem ní
      const stride = skiStride(phase, side), z = stride.z * swing, heel = stride.heel * swing, toe = d.toeZ * 0.92, [y, back] = rotYZ(ankleY, -toe, heel);
      legTo(d, side, hipY, out.pelvisZ, y + feet[side], z * d.height + toe + back, 0.02 + heel, pelvis, out);
      const thigh = side ? BONE.R_THIGH : BONE.L_THIGH;
      r[thigh * 3 + 1] = sign * 0.015;
      r[thigh * 3 + 2] = sign * 0.025;
      continue;
    }
    const stride = plow || downhill ? 0 : Math.sin(TAU * phase + side * Math.PI);
    const push = Math.max(0, stride);
    const ankleZ = downhill ? 0.045 * d.height : (double ? 0.018 : 0.05) * d.height * Math.max(0, -stride);
    legTo(d, side, hipY, out.pelvisZ, ankleY + feet[side] + d.height * 0.026 * push, ankleZ + stride * d.height * 0.12,
      downhill ? -0.12 : 0.02, pelvis, out);
    const thigh = side ? BONE.R_THIGH : BONE.L_THIGH;
    r[thigh * 3 + 1] = plow ? -sign * 0.23 : sign * (0.015 + push * 0.075);
    r[thigh * 3 + 2] = sign * (0.025 + push * 0.05);
  }

  const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, pelvis, spine, chest);
  const torso = pelvis + spine + chest;
  for (let side = 0; side < 2; side++) {
    const sign = side ? -1 : 1;
    armToGrip(d, side, [sign * d.shoulderX, sh[0], sh[1]], grips[side].at, torso, -1, out, -0.5, 0.35);
  }
  return out;
}

/** Obě ruce drží před pasem ovladač, hlava sleduje jeho displej. */
export function remotePose(base: PoseOut, d: AvatarDims): PoseOut {
  const p = copyPose(base, newPose()), r = p.rot;
  const torso = r[BONE.PELVIS * 3] + r[BONE.SPINE * 3] + r[BONE.CHEST * 3];
  const sh = shoulderPos(d, p.pelvisY, p.pelvisZ, r[BONE.PELVIS * 3], r[BONE.SPINE * 3], r[BONE.CHEST * 3]);
  for (const side of [0, 1]) {
    armTo(d, side, sh, d.hipY + 0.13 * d.height, 0.17 * d.height, torso, p);
    r[(side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3 + 2] = (side ? 1 : -1) * 0.12;
  }
  r[BONE.HEAD * 3] = 0.3; r[BONE.HEAD * 3 + 1] = 0;
  return p;
}

export const PHOTO_POSES = ['original', 'wave', 'point', 'cheer', 'stand', 'selfie', 'sit', 'lean'] as const;
export type PhotoPose = typeof PHOTO_POSES[number];

/** Úhly levého ramene a lokte při ukazování, společné pro obě kostry. */
export const POINT_ARM_ANGLES = [-1.5, -.05] as const;

/** Původní gesta ponechají nohy v animaci. Celotělové pózy vycházejí ze stání na zemi. */
export function photoPose(base: PoseOut, pose: PhotoPose, d: AvatarDims): PoseOut {
  const p = copyPose(base, newPose()), r = p.rot;
  if (pose === 'sit') {
    // Počátek hráče je na zemi, nikoliv na sedáku jako u ridePose.
    ridePose(d, 'sit', { crank: null, crankR: 0, grip: null }, 0, 0, p);
    const hip = d.kneeY + .04 * d.height;
    p.pelvisY = hip - d.hipY;
    for (const side of [0, 1]) {
      legTo(d, side, hip, 0, d.ankleY, d.hipY - d.kneeY, 0, r[BONE.PELVIS * 3], p);
    }
  }
  if (pose === 'stand' || pose === 'selfie' || pose === 'lean') idlePose(d, 0, p);
  if (pose === 'selfie' || pose === 'lean') {
    const selfie = pose === 'selfie';
    const pitch = selfie ? 0 : .27;
    r[BONE.SPINE * 3] = pitch;
    r[BONE.CHEST * 3] = 0;
    const sh = shoulderPos(d, p.pelvisY, p.pelvisZ, 0, pitch, 0);
    const reach = d.upperArm + d.forearm;
    armTo(d, 1, sh, sh[0] + reach * (selfie ? .39 : -.18), sh[1] + reach * .86, pitch, p);
    r[BONE.HEAD * 3] = selfie ? -.18 : -pitch;
    r[BONE.HEAD * 3 + 1] = selfie ? -.27 : .12;
  }
  if (pose === 'wave' || pose === 'cheer') {
    r[BONE.R_UPPER_ARM * 3 + 2] = -2.35;
    r[BONE.R_FOREARM * 3] = -.45;
    r[BONE.HEAD * 3 + 2] = .12;
  }
  if (pose === 'cheer') r[BONE.L_UPPER_ARM * 3 + 2] = 2.35;
  if (pose === 'point') {
    r[BONE.L_UPPER_ARM * 3] = POINT_ARM_ANGLES[0];
    r[BONE.L_FOREARM * 3] = POINT_ARM_ANGLES[1];
    r[BONE.HEAD * 3 + 1] = .2;
  }
  return p;
}

/** Krátké leknutí: ruce k hrudi a mírně od těla. Dávkoví chodci čtou úhly paží. */
export function startledPose(out: PoseOut): PoseOut {
  const r = out.rot;
  for (const arm of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
    r[arm * 3] = -0.46;
    r[(arm + 1) * 3] = -1.32;
  }
  return out;
}
