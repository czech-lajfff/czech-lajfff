// Póza chodce z davu (stavy a fáze z `PeopleSlots`) převedená na kostru postavy Ultra. Úhly paží, sezení a gest jsou
// tytéž jako ve vertex shaderu jednodušší postavy (`stateAngle`), takže při výměně podoby nic neposkočí a deštník
// zůstane v ruce. Chůze a běh používají krok hráče (`gaitPose`) s fází a délkou kroku chodce.
import { smoothstep } from '../../core/util';
import { Euler, Quaternion, Vector3, type Bone } from 'three';
import { BONE, gaitPose, idlePose, legTo, blendPose, newPose, type AvatarDims, type PoseOut } from '../../player/avatarPose';
import { horsePose } from '../../player/horsePose';
import { sportPose, type SportPose, type SportState } from '../../player/sportPose';
import { BEND_ANGLES, bendDepth, bodyDrop, bodyLean, bodyTip, CARRY_ANGLES, HOLD_ANGLES, PIVOTS_PER_ARCH, ARMS, NO_STANCE, stancePose, type Stance, saveHeight, saveSide, STATE, STOW_ANGLES, STROKE, stroke, swimHead, stateAngle, linkAngle, talkLift } from '../rig';
import type { SeatBack } from '../seatBack';
export { SEAT_BACKS, type SeatBack } from '../seatBack';
import { PIVOTS } from '../archetypes';
import { skaterPose } from './skaterPose';

const TAU = Math.PI * 2;
/** sed: opřený o opěradlo s nohama kus vpředu, nebo noha přes nohu (`crossed` pravá přes levou, `crossedLeft` naopak) */
export type SitStyle = 'back' | 'crossed' | 'crossedLeft' | CabinStyle;
/** sed ve voze, kde je málo místa: kolena od sebe, chodidla stažená pod sedák, jedno chodidlo vpředu */
export type CabinStyle = 'apart' | 'tucked' | 'ahead' | 'aheadLeft';
/** náklon trupu, posun levého a pravého chodidla vpřed (m postavy vysoké 1,75 m) a rozevření stehen (rad) */
const CABIN: Record<CabinStyle, readonly [lean: number, left: number, right: number, open: number]> = {
  apart: [0.05, 0.03, 0.01, 0.17], tucked: [0.02, -0.09, -0.06, 0.02], ahead: [-0.05, 0, 0.13, 0.07], aheadLeft: [-0.05, 0.13, 0, 0.07],
};
/** jak sedí cestující se stálým číslem `seed`; třetina má nohy rovně */
export function cabinStyle(seed: number, skirt: boolean): CabinStyle | undefined {
  const k = (Math.imul(seed ^ (seed >>> 13), 0x5bd1e995) >>> 0) % 12;
  return k < 4 ? undefined : k < 6 ? 'ahead' : k < 8 ? 'aheadLeft' : k < 10 || skirt ? 'tucked' : 'apart';
}

/** kyčle sedícího jsou nad sedákem o tenhle podíl výšky */
export const SEAT_HIP = 0.025;
/** posun pánve a sklon trupu, se kterými záda leží na opěradle (v měřítku kostry) */
export interface SeatRest { z: number; tilt: number; /** o kolik je sedák výš než sed postavy: s ním stojí chodidla přesně na podlaze, bez něj nohy visí */ drop?: number }
/** `depth` = jak daleko za osou těla jsou záda i s oděvem, `hip` = výška kyčlí nad sedákem; `k` = měřítko postavy */
export function seatRest(b: SeatBack, depth: number, hip: number, k: number, drop?: number): SeatRest {
  // Hloubka zad je kolmá na opěradlo. Silnější postava se musí smět posunout i dopředu.
  const behind = (b.z - Math.tan(b.tilt) * (b.y - hip * k)) / k;
  return { z: Math.max(-0.13, depth / Math.cos(b.tilt) - behind + 0.005), tilt: b.tilt, drop };
}

/** přední plocha latí opěradla lavičky; židle zahrádky ho mají skoro stejně daleko */
export const BENCH_BACK: SeatBack = { z: 0.131, y: 0.235, tilt: 0.21 };
/** Na lavičce je opěradlo blíž než záda kabátu: kdo je silně oblečený, sedí o to víc vpředu (`depth` z `benchDepth`). Sklon trupu určuje póza. */
export const benchRest = (depth: number, hip: number, k: number): SeatRest => ({ z: Math.max(0, Math.min(0.1, depth - (BENCH_BACK.z - BENCH_BACK.tilt * (BENCH_BACK.y - hip * k)) / k + 0.004)), tilt: 0 });

/** kde má koleno sedící v sukni osu (podíl výšky postavy od středu): kolena i stehna se právě dotýkají */
const KNEES = 0.027;
const half = new Quaternion(), straight = new Quaternion(), RIGHT = new Vector3(1, 0, 0);
/** V sukni se sedí s koleny a kotníky u sebe a nohama stejně daleko vpředu, ať je základní póza jakákoli. `w` = jak moc už sedí (0–1). */
export function closeKnees(bones: readonly Bone[], d: AvatarDims, w: number): void {
  if (w <= 0) return;
  const yaw = Math.asin((d.hipX - KNEES * d.height) / (d.hipY - d.kneeY)), [thigh, knee, foot] = [0, 1, 2].map((k) => (bones[THIGH[0] + k].rotation.x + bones[THIGH[1] + k].rotation.x) / 2);
  THIGH.forEach((t, i) => {
    const T = bones[t], S = bones[t + 1], F = bones[t + 2], mix = (a: number, b: number) => a + (b - a) * w;
    T.rotation.set(mix(T.rotation.x, thigh), mix(T.rotation.y, (i ? 1 : -1) * yaw), mix(T.rotation.z, 0));
    // holeň zůstane v rovině kroku, jinak by se u natažených nohou zkřížily kotníky
    half.copy(T.quaternion).invert().multiply(straight.setFromAxisAngle(RIGHT, T.rotation.x + knee));
    S.quaternion.slerp(half, w);
    F.rotation.set(mix(F.rotation.x, foot), mix(F.rotation.y, 0), mix(F.rotation.z, 0));
  });
}

/** paže, která něco drží: váha držené pózy a její poslední úhly (nadloktí vpřed, natočení, předloktí) */
export interface HeldArm { w: number; at: [number, number, number] }
/** Držená věc je v ruce hned, ze spuštěné ruky se paže zvedá a po puštění klesá plynule. */
export function stepArm(arm: HeldArm, hold: number, lower: number, dt: number): void {
  arm.w = !hold ? Math.max(0, arm.w - dt / 0.35) : lower ? Math.min(1, arm.w + dt / 0.25) : 1;
}

export interface PedPose {
  /** jak sedí ve stavu SIT; bez hodnoty rovně, stehna vodorovně */
  sit?: SitStyle;
  /** opěradlo sedadla ve voze; záda se o něj opřou */
  rest?: SeatRest;
  state: number; prev: number; blend: number; phase: number; amp: number;
  /** 0 volná ruka, 1 deštník, 2 podávaná zásilka */
  hold: number;
  /** jak daleko už drženou věc spustila (`PeopleSlots.lower`) */
  lower?: number;
  /** plynulé zvednutí a puštění paže; bez hodnoty hned */
  arm?: HeldArm;
  /** postoj stojícího; bez hodnoty rovný */
  stance?: Stance;
  /** držení za ruku (`LINK`) */
  link?: number;
  /** délka dvojkroku při měřítku 1 (m) */
  cycle: number;
  /** měřítko postavy (výchozí 1); výška zákroku a míče je ve skutečných metrech */
  scale?: number;
  /** čas pro dýchání (s) */
  time: number;
}
const THIGH = [BONE.L_THIGH, BONE.R_THIGH], UPPER = [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM];
const a = newPose(), b = newPose();

/** fáze dvojkroku hráče (levá noha dosedá v 0) z fáze chodce (levá noha uprostřed opory v 0) */
export const gaitPhase = (phase: number): number => { const p = phase / TAU + 0.25; return p - Math.floor(p); };
/** natažené sezení a řízení nemá co dělat s dosedáním nohou */
export const seated = (state: number): boolean => state === STATE.SIT || state === STATE.DRIVE || state === STATE.LIE;
export const lying = (state: number): boolean => state === STATE.DOWN || state === STATE.FALL || state === STATE.GETUP;

/** sportovní stavy davu hrají stejné pózy jako hráč (`sportPose.ts`) */
const SPORT: Partial<Record<number, SportState>> = {
  [STATE.KICK]: 'kick', [STATE.SIDEFOOT]: 'sideFoot', [STATE.HEADER]: 'header', [STATE.THIGH]: 'thighTouch', [STATE.KEEPER]: 'keeper', [STATE.SAVE]: 'keeperSave',
  [STATE.DRIBBLE]: 'dribbleFeet', [STATE.DEFEND]: 'defend', [STATE.CHEER]: 'celebrate', [STATE.DEJECTED]: 'dejected',
};
export const sporting = (state: number): boolean => SPORT[state] !== undefined;
/** o kolik se naznak narovnají záda, aby ležela i lopatkami (rad) */
const FLAT_SPINE = 0.08;
/** přetočení ruky plavce kolem osy paže při splývání, v rozevření a pod hrudí (rad) */
const PALM = [-2.1, -1.1, -0.25] as const;
const detail: SportPose = {};
const wrap = (x: number) => x - TAU * Math.round(x / TAU);
/** paže z pořadí os hráče (XYZ) do pořadí chodce (YXZ); ze dvou stejných zápisů ten s menším natočením kolem svislé osy */
function toYXZ(r: PoseOut['rot'], o: number): void {
  const sx = Math.sin(r[o]), cx = Math.cos(r[o]), sy = Math.sin(r[o + 1]), cy = Math.cos(r[o + 1]), sz = Math.sin(r[o + 2]), cz = Math.cos(r[o + 2]);
  let x = Math.asin(Math.max(-1, Math.min(1, sx * cy))), y = Math.atan2(sy, cx * cy), z = Math.atan2(cx * sz + sx * cz * sy, cx * cz - sx * sz * sy);
  if (Math.abs(y) > Math.PI / 2) { x = wrap(Math.PI - x); y = wrap(y + Math.PI); z = wrap(z + Math.PI); }
  r[o] = x; r[o + 1] = y; r[o + 2] = z;
}

/** opěradla laviček a sedadel jsou zakloněná o 10–12° */
export const RECLINE = 0.17;
function sitStyle(d: AvatarDims, style: SitStyle, out: PoseOut, rest?: SeatRest): void {
  const r = out.rot;
  if (style === 'back') {
    // pánev s trupem se opře, hlava zůstane rovně; chodidla jsou o kus vpředu celou plochou na zemi
    r[BONE.PELVIS * 3] = -RECLINE; r[BONE.HEAD * 3] += RECLINE * 0.8;
    for (let i = 0; i < 2; i++) {
      const ahead = (i ? 0.1 : 0.17) * d.height / 1.75, y = d.hipY + out.pelvisY;
      legTo(d, i, y, out.pelvisZ, d.ankleY, out.pelvisZ + d.hipY - d.kneeY + ahead, 0, -RECLINE, out);
      r[THIGH[i] * 3 + 1] = (i ? -1 : 1) * 0.1;
    }
    return;
  }
  if (style !== 'crossed' && style !== 'crossedLeft') {
    const [own, left, right, open] = CABIN[style], lean = rest && style !== 'apart' ? -rest.tilt : own;
    r[BONE.PELVIS * 3] = lean; r[BONE.HEAD * 3] -= lean * 0.8;
    for (let i = 0; i < 2; i++) {
      legTo(d, i, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY - (rest?.drop ?? 0), out.pelvisZ + d.hipY - d.kneeY + (i ? right : left) * d.height / 1.75, 0, lean, out);
      r[THIGH[i] * 3 + 1] = (i ? -1 : 1) * open;
    }
    return;
  }
  // horní noha leží stehnem na druhém koleni a holeň visí šikmo vpřed, spodní stojí víc pod tělem
  const up = style === 'crossed' ? 1 : 0, s = up ? -1 : 1, T = THIGH[up] * 3, L = THIGH[1 - up] * 3, len = d.hipY - d.kneeY;
  const high = -Math.PI / 2 - Math.asin(0.068 * d.height / len), swing = -0.52;
  r[BONE.PELVIS * 3] = -0.05; r[BONE.HEAD * 3] += 0.04;
  r[T] = high + 0.05; r[T + 1] = -s * Math.asin(Math.min(0.9, (2 * d.hipX + 0.004 * d.height) / len)); r[T + 3] = swing - high; r[T + 6] = 0.42;
  r[L] += 0.05; r[L + 1] = s * 0.13; r[L + 3] += 0.16; r[L + 6] -= 0.16;
}

const qThigh = new Quaternion(), qOpen = new Quaternion(), qBody = new Quaternion(), swimEuler = new Euler(), armAxis = new Vector3(), UP = new Vector3(0, 1, 0);
/**
 * Plavec: dlaně vpředu dolů, při záběru proti vodě a pod hrudí k sobě. Stehna se rozevírají kolem svislice, ne kolem osy skloněné
 * pánve (jinak by šla kolena k sobě); při kopu míří špičky ven.
 */
function swimLimbs(d: AvatarDims, ph: number, pelvis: number, r: PoseOut['rot']): void {
  const out = stroke(ph, STROKE.out), pull = stroke(ph, STROKE.pull), reach = stroke(ph, STROKE.reach), turned = stroke(ph, STROKE.draw) - stroke(ph, STROKE.close);
  const twist = PALM[0] + (PALM[1] - PALM[0]) * out + (PALM[2] - PALM[1]) * pull + (PALM[0] - PALM[2]) * reach;
  for (let i = 0; i < 2; i++) {
    const s = i ? -1 : 1, u = UPPER[i] * 3;
    // přetočení nese napůl nadloktí a napůl předloktí jako ve skutečné paži; loket ani ruka se tím nepohnou
    armAxis.set(-s * Math.sin(d.armTilt), Math.cos(d.armTilt), 0);
    qOpen.setFromAxisAngle(armAxis, s * twist * 0.5);
    swimEuler.set(r[u], r[u + 1], 0, 'YXZ'); swimEuler.setFromQuaternion(qThigh.setFromEuler(swimEuler).multiply(qOpen), 'YXZ');
    r[u] = swimEuler.x; r[u + 1] = swimEuler.y; r[u + 2] = swimEuler.z;
    qThigh.setFromAxisAngle(RIGHT, r[u + 3]).multiply(qOpen).multiply(qOpen).premultiply(qOpen.invert());
    swimEuler.setFromQuaternion(qThigh, 'XYZ');
    r[u + 3] = swimEuler.x; r[u + 4] = swimEuler.y; r[u + 5] = swimEuler.z;
    const t = THIGH[i] * 3;
    qThigh.setFromAxisAngle(RIGHT, stateAngle(STATE.SWIM, 2 + i, 0, ph, 0, 0)).premultiply(qOpen.setFromAxisAngle(UP, -s * stateAngle(STATE.SWIM, 2 + i, 2, ph, 0, 0))).premultiply(qBody.setFromAxisAngle(RIGHT, -pelvis));
    swimEuler.setFromQuaternion(qThigh, 'YXZ');
    r[t] = swimEuler.x; r[t + 1] = swimEuler.y; r[t + 2] = swimEuler.z;
    r[t + 6] = stateAngle(STATE.SWIM, 2 + i, 3, ph, 0, 0); r[t + 7] = s * 0.7 * turned;
  }
}

function pose(d: AvatarDims, body: number, state: number, p: PedPose, out: PoseOut): void {
  const r = out.rot;
  if (state === STATE.SKATE) { skaterPose(d, p.phase, p.amp, out); return; }
  if (state === STATE.WALK || state === STATE.RUN) {
    const run = state === STATE.RUN ? 1 : 0;
    gaitPose(d, gaitPhase(p.phase), { cycle: p.cycle, stance: run ? 0.32 : 0.58, run, natural: true }, out);
    if (p.amp < 0.98) { idlePose(d, p.time, a); blendPose(a, out, smoothstep(0, 0.6, p.amp), out); }
    return;
  }
  if (state === STATE.RIDE) {
    horsePose(d, 1 / (p.scale ?? 1), p.time, out);
    for (const u of UPPER) toYXZ(r, u * 3);
    return;
  }
  const sport = SPORT[state];
  if (sport) {
    detail.power = p.amp; detail.height = 0.4 + 0.2 * p.amp;
    detail.side = state === STATE.SAVE ? saveSide(p.amp) : 0; detail.saveHeight = 0.2 + 1.8 * saveHeight(p.amp);
    // výskok radosti a krok obránce jdou s fází jednoduché postavy
    const time = state === STATE.CHEER ? p.phase / (TAU * 0.9) : state === STATE.DEFEND ? p.phase / 9 : p.time;
    sportPose(d, sport, detail, 1 / (p.scale ?? 1), p.phase, time, gaitPhase(p.phase), { cycle: p.cycle, stance: 0.36, run: 0.8, natural: true }, p.amp, out);
    for (const u of UPPER) toYXZ(r, u * 3);
    return;
  }
  idlePose(d, p.time, out);
  const clap = PIVOTS[(body * PIVOTS_PER_ARCH + 4) * 4 + 1], sit = seated(state);
  if (sit) {
    out.pelvisY = d.kneeY - d.hipY;
    for (const i of [BONE.PELVIS, BONE.SPINE]) r[i * 3] = 0;
  }
  if (sit || lying(state) || state === STATE.STUMBLE || state === STATE.SWIM) for (let i = 0; i < 2; i++) {
    const t = THIGH[i] * 3, hip = stateAngle(state, 2 + i, 0, p.phase, p.amp, clap), knee = stateAngle(state, 2 + i, 1, p.phase, p.amp, clap);
    r[t] = hip; r[t + 1] = (i ? -1 : 1) * 0.06; r[t + 3] = knee;
    r[t + 6] = lying(state) ? 0.35 : -(hip + knee);
  }
  if (state !== STATE.STAND) for (let i = 0; i < 2; i++) {
    // volné ruce čekajícího visí jako ve stoji; telefon v pravé drží `hold`
    if (state === STATE.WAIT || state === STATE.LISTEN) continue;
    const u = UPPER[i] * 3;
    r[u] = stateAngle(state, i, 0, p.phase, p.amp, clap);
    r[u + 1] = (i ? 1 : -1) * stateAngle(state, i, 2, p.phase, p.amp, clap);
    r[u + 2] = 0;
    r[u + 3] = stateAngle(state, i, 1, p.phase, p.amp, clap);
  }
  if (state === STATE.SIT) {
    if (p.rest) out.pelvisZ += p.rest.z;
    if (p.sit) sitStyle(d, p.sit, out, p.rest);
    else if (p.rest) {
      // rovně sedící se jen opře, nohy zůstanou, jak byly
      r[BONE.PELVIS * 3] -= p.rest.tilt; r[BONE.HEAD * 3] += p.rest.tilt * 0.8;
      for (const t of THIGH) r[t * 3] += p.rest.tilt;
      if (p.rest.drop !== undefined) for (let i = 0; i < 2; i++) {
        // kotník svisle na podlahu, dopředu a dozadu zůstane, kde byl; chodidlo drží směr
        const t = THIGH[i] * 3, turn = r[t] - p.rest.tilt, shin = turn + r[t + 3], z = out.pelvisZ - (d.hipY - d.kneeY) * Math.sin(turn) - (d.kneeY - d.ankleY) * Math.sin(shin);
        legTo(d, i, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY - p.rest.drop, z, shin + r[t + 6], -p.rest.tilt, out);
      }
    }
  }
  if (state === STATE.LIE || state === STATE.SWIM) {
    // trup se sklání v pánvi, nohy drží směr; hlava se vyrovnává dopředu
    const swim = state === STATE.SWIM, tip = bodyTip(state, p.phase, p.amp), pelvis = swim ? tip : tip * 0.8;
    r[BONE.PELVIS * 3] = pelvis; r[BONE.SPINE * 3] = tip - pelvis - (swim ? 0 : FLAT_SPINE * Math.max(0, p.amp)); r[BONE.CHEST * 3] = 0.008 * Math.sin(p.time * 1.6);
    r[BONE.HEAD * 3] = swim ? -swimHead(p.phase, p.amp) : p.amp > 0.5 ? 0.12 : -tip * 0.45;
    if (swim) swimLimbs(d, p.phase, pelvis, r);
    else for (const t of THIGH) { r[t * 3] -= pelvis; r[t * 3 + 6] = 0.35; }
    // naplocho: paže kousek od těla, dlaně dolů
    if (!swim) for (let i = 0; i < 2; i++) { const flat = (i ? -1 : 1) * Math.max(0, p.amp); r[UPPER[i] * 3] += 0.03 * Math.abs(flat); r[UPPER[i] * 3 + 2] = 0.19 * flat; r[UPPER[i] * 3 + 4] = -0.9 * flat; }
  }
  // ruce sedícího leží na stehnech
  if (state === STATE.SIT) for (const u of UPPER) { r[u * 3] = -0.34 - 0.01 * Math.sin(p.phase); r[u * 3 + 3] = -0.7; }
  if (state === STATE.TALK) {
    // důraz hlavou a trupem podle gesta, dlaň se při zdvihu otevírá vzhůru
    const L = talkLift(p.phase, false), R = talkLift(p.phase, true);
    r[BONE.L_FOREARM * 3 + 1] = 0.75 * L; r[BONE.R_FOREARM * 3 + 1] = -0.75 * R;
    r[BONE.CHEST * 3 + 1] += 0.07 * (R - L); r[BONE.CHEST * 3] += 0.03 * (L + R);
    r[BONE.HEAD * 3] += 0.045 * Math.sin(p.phase * 11) * Math.max(L, R) - 0.02; r[BONE.HEAD * 3 + 1] += 0.06 * Math.sin(p.phase * 3) - 0.05 * (R - L);
    r[BONE.HEAD * 3 + 2] = 0.05 * Math.sin(p.phase * 2);
  }
  if (state === STATE.LISTEN || state === STATE.FOLDED) {
    // hlava lehce nakloněná, občas přikývne
    const nod = Math.max(0, Math.sin(p.phase * 2)) ** 6;
    r[BONE.HEAD * 3] += 0.03 + 0.11 * nod * Math.max(0, Math.sin(p.time * 7)); r[BONE.HEAD * 3 + 2] = 0.07 * Math.sin(p.phase + 0.6);
    if (state === STATE.LISTEN) { r[BONE.R_THIGH * 3] = -0.16; r[BONE.R_THIGH * 3 + 1] = -0.26; r[BONE.R_SHIN * 3] = 0.24; r[BONE.R_FOOT * 3] = -0.08; }
  }
  if (state === STATE.BEND) {
    const w = bendDepth(p.phase), thigh = BEND_ANGLES.thigh * w, shin = (BEND_ANGLES.knee - BEND_ANGLES.thigh) * w, T = d.hipY - d.kneeY, S = d.kneeY - d.ankleY;
    const lean = BEND_ANGLES.lean * w, tilt = 0.4 * lean;
    out.pelvisY += T * Math.cos(thigh) + S * Math.cos(shin) - T - S; out.pelvisZ -= T * Math.sin(thigh) - S * Math.sin(shin);
    r[BONE.PELVIS * 3] += tilt; r[BONE.SPINE * 3] += 0.32 * lean; r[BONE.CHEST * 3] += 0.28 * lean; r[BONE.HEAD * 3] -= 0.35 * lean;
    for (let i = 0; i < 2; i++) legTo(d, i, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY, 0.012 * d.height * (i ? -1 : 1), 0, tilt, out);
  }
  // kdo při čekání něco drží, dívá se do telefonu (pod deštníkem je stav STAND)
  if (state === STATE.WAIT && p.hold === 1) { r[BONE.HEAD * 3] += 0.34; r[BONE.HEAD * 3 + 1] = -0.12; r[BONE.CHEST * 3] += 0.05; }
}

/** pohled na cíl `dx`, `dy`, `dz` (m, od očí, osy světa) z těla natočeného o `heading`: natočení vlevo a sklon dolů (rad); null = cíl je příliš daleko nebo za zády */
export function gazeTo(dx: number, dy: number, dz: number, heading: number, reach = 15): [number, number] | null {
  const far = Math.hypot(dx, dz);
  if (far > reach || far < 0.15) return null;
  const a = Math.atan2(dx, dz) - heading, yaw = Math.atan2(Math.sin(a), Math.cos(a));
  return Math.abs(yaw) > 2.1 ? null : [yaw, -Math.atan2(dy, far)];
}

const stance = [0, 0, 0, 0, 0, 3, 0];
/** kostra Ultra má kolena pokrčená už v klidovém stoji, postoj jim přidává méně */
const KNEE = 0.6;

/** póza ve stavu s prolnutím; vrací i natočení celého těla při pádu (0 = stojí) */
export function pedPose(d: AvatarDims, body: number, p: PedPose, out: PoseOut): { lean: number; down: number; drop: number } {
  pose(d, body, p.state, p, out);
  if (p.blend < 0.999 && p.prev !== p.state) { pose(d, body, p.prev, p, b); blendPose(b, out, p.blend, out); }
  const held = p.arm ? p.arm.w : p.hold ? 1 : 0;
  if (held > 0) {
    const u = BONE.R_UPPER_ARM * 3, r = out.rot, free = [r[u], r[u + 1], r[u + 3]], mix = (a: number, b: number, t: number) => a + (b - a) * t;
    let at: number[] = p.arm?.at ?? free;
    if (p.hold) {
      const h = p.hold === 2 ? CARRY_ANGLES : HOLD_ANGLES, low = p.hold === 1 ? p.lower ?? 0 : 0, to = low < 0 ? [STOW_ANGLES[0], STOW_ANGLES[2], STOW_ANGLES[1]] : free;
      at = [h[0], h[2], h[1]].map((v, i) => mix(v, to[i], Math.abs(low)));
      if (p.arm) p.arm.at = [at[0], at[1], at[2]];
    }
    r[u] = mix(free[0], at[0], held); r[u + 1] = mix(free[1], at[1], held); r[u + 2] *= 1 - held * (1 - Math.max(0, p.hold === 1 ? p.lower ?? 0 : 0)); r[u + 3] = mix(free[2], at[2], held);
  }
  const link = p.link ?? 0, side = link > 2 ? 1 : 0;
  if (link && !(side && p.hold)) {
    const u = UPPER[side] * 3;
    out.rot[u] = linkAngle(link, side, 0)!; out.rot[u + 1] = (side ? 1 : -1) * linkAngle(link, side, 2)!; out.rot[u + 2] = 0; out.rot[u + 3] = linkAngle(link, side, 1)!; out.rot[u + 4] = 0;
  }
  // postoj stojícího jako u jednoduché postavy: boky do strany s chodidly na místě, pokrčená odlehčená noha,
  // natočený trup a hlava, nakloněná ramena a paže
  const own = p.stance ?? NO_STANCE, [shift, turn, head, roll, knee, free, arms] = stancePose(own, p.prev, p.state, p.blend, stance), r = out.rot, bend = knee * KNEE;
  out.pelvisX = shift; out.freeLeg = free - 2; out.freeDrop = 0;
  if (shift || turn || head) {
    const lean = -Math.asin(shift / (d.hipY - d.ankleY));
    r[BONE.SPINE * 3 + 1] += turn / 2; r[BONE.CHEST * 3 + 1] += turn / 2; r[BONE.HEAD * 3 + 1] += head;
    r[BONE.SPINE * 3 + 2] += roll / 2; r[BONE.CHEST * 3 + 2] += roll / 2; r[BONE.HEAD * 3 + 2] -= roll / 2;
    for (const side of THIGH) { r[side * 3 + 2] += lean; r[side * 3 + 8] -= lean; }
    const leg = THIGH[free - 2] * 3, thigh = r[leg], shin = thigh + r[leg + 3];
    r[leg] -= bend / 2; r[leg + 3] += bend; r[leg + 6] -= bend / 2;
    // o kolik se ohnutá noha zkrátila, o tolik níž nasedá kyčel
    out.freeDrop = (d.hipY - d.kneeY) * (Math.cos(thigh) - Math.cos(r[leg])) + (d.kneeY - d.ankleY) * (Math.cos(shin) - Math.cos(r[leg] + r[leg + 3]));
  }
  if (arms && !held && !link) for (let i = 0; i < 2; i++) {
    const to = ARMS[own[1]]?.[i], u = UPPER[i] * 3;
    if (!to) continue;
    r[u] += (to[0] - r[u]) * arms; r[u + 1] += ((i ? 1 : -1) * to[1] - r[u + 1]) * arms; r[u + 3] += (to[2] - r[u + 3]) * arms;
  }
  const t = p.blend;
  return {
    lean: bodyLean(p.prev, p.state, t, p.phase),
    down: (p.prev === STATE.DOWN ? 1 - t : 0) + (p.state === STATE.DOWN ? t : 0),
    drop: bodyDrop(p.prev, p.state, t, p.phase),
  };
}
