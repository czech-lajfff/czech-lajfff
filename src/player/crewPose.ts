// Pózy záchranných složek (mise #191, #193, #196, #197): pacient na nosítkách a vsedě u opory, klek u pacienta,
// tlačení nosítek a popelnic, proudnice a těžký nástroj. Čistá logika bez three.js jako avatarPose.ts; ruce jdou na
// zadané body v prostoru a trup se nakloní jen tak, aby na ně dosáhly. Testy v tests/unit/crewPose.test.ts.
import { lerp, smoothstep } from '../core/util';
import { armToGrip, blendPose, BONE, gaitPose, idlePose, legTo, newPose, shoulderPos, type AvatarDims, type GaitParams, type PoseOut } from './avatarPose';

export type WorkState = 'lie' | 'sitSupport' | 'kneel' | 'push' | 'hose' | 'tool';
type Vec3 = [number, number, number];

/** Podrobnosti pracovní pózy. Míry v metrech v soustavě postavy: počátek na zemi, +x vlevo, +y nahoru, +z dopředu. */
export interface WorkPose {
  /** střed dlaně; může se měnit každý snímek, bez něj platí výchozí místo pózy */
  leftHand?: readonly [number, number, number];
  rightHand?: readonly [number, number, number];
  /** lie: výška podložky (výchozí 0,65); počátek postavy je na zemi pod pánví, hlava míří na −z */
  surface?: number;
  /** lie: ruce podél těla, nebo na břiše */
  handsOn?: 'sides' | 'belly';
  /** kneel: 2 = obě kolena, 1 = pravé koleno na zemi a levé chodidlo vpředu; kolena jsou nad počátkem postavy */
  knees?: 1 | 2;
  /** sitSupport: rozevření nohou od osy (rad); instruktor tandemu sedí kolem cestujícího */
  apart?: number;
  /** push: chůze pozadu (druhá osoba u nohou nosítek) */
  reverse?: boolean;
  /** hose: míření v radiánech, kladné doleva a nahoru */
  yaw?: number;
  pitch?: number;
  /** natočení a sevření levé a pravé dlaně místo výchozích */
  turn?: readonly [GripTurn, GripTurn];
}

/** úchop ruky v souřadnicích pózy (metry / měřítko): střed dlaně, směr prstů, směr dlaně a sevření 0–1 */
/** `elbow` = kam se v Ultra ohne loket (směr v soustavě postavy); bez něj dozadu, což je u ruky nad ramenem nad hlavu */
/** `ends`: ohnutí posledních článků prstů (rad), jen podrobná postava */
export interface HandGrip { at: Vec3; fingers: Vec3; palm: Vec3; curl: number; elbow?: Vec3; ends?: number }

export type GripTurn = Readonly<Omit<HandGrip, 'at'>>;

const WORK_STATES: ReadonlySet<string> = new Set<WorkState>(['lie', 'sitSupport', 'kneel', 'push', 'hose', 'tool']);
export const isWorkState = (state: string | null): state is WorkState => state !== null && WORK_STATES.has(state);
/** doba prolnutí do pracovní pózy a z ní (s): do kleku i na nosítka se člověk skládá déle než do sedla */
export const WORK_FADE = 0.55;

const THIGHS = [BONE.L_THIGH, BONE.R_THIGH] as const;
const standing = newPose();
const NONE: WorkPose = {};

/** náklon trupu rozložený do pánve, páteře a hrudníku; hlava zůstává zčásti vzpřímená */
function bend(lean: number, out: PoseOut): void {
  const r = out.rot;
  r[BONE.PELVIS * 3] = lean * 0.35; r[BONE.SPINE * 3] = lean * 0.35; r[BONE.CHEST * 3] = lean * 0.3;
  r[BONE.HEAD * 3] = lean * -0.45;
}

/** nejmenší náklon trupu v mezích, při kterém obě ruce dosáhnou na svůj bod */
function reachLean(d: AvatarDims, pelvis: (lean: number) => [number, number], grips: readonly HandGrip[], min: number, max: number): number {
  const arm = (d.upperArm + d.forearm + d.handLen * 0.5) * 0.95;
  const short = (lean: number) => {
    const [y, z] = pelvis(lean), sh = shoulderPos(d, y, z, lean * 0.35, lean * 0.35, lean * 0.3);
    return grips.some((g, side) => Math.hypot(g.at[0] - (side ? -1 : 1) * d.shoulderX, g.at[1] - sh[0], g.at[2] - sh[1]) > arm);
  };
  if (!short(min)) return min;
  let lo = min, hi = max;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (short(m)) lo = m; else hi = m; }
  return hi;
}

/** jízdní páka: kloub vůči kořeni postavy (m), délka ke středu madla a sklon (rad, kladný dopředu) */
export interface LeverGrip { at: readonly [number, number, number]; reach: number; tilt: number }
/** poloměr madla páky pod dlaní (m) */
const LEVER_KNOB = 0.016;
/** Ruce řidiče u pultu pro `RideRig.hands`: levá shora na příčném madle páky a jde s ním, pravá volně leží dlaní na místě `rest`. */
export function leverHands(lever: LeverGrip, rest: readonly [number, number, number]): [HandGrip, HandGrip] {
  const { at, reach, tilt } = lever, a = 0.3 + tilt * 0.45, s = Math.sin(a), c = Math.cos(a);
  // zápěstí se s pákou naklání jen zčásti, zbytek vyrovná předloktí
  return [
    grip([at[0], at[1] + Math.cos(tilt) * reach + c * LEVER_KNOB, at[2] + Math.sin(tilt) * reach + s * LEVER_KNOB], [0.1, -s, c], [0, -c, -s], 0.95),
    grip([rest[0], rest[1], rest[2]], [0.14, -0.1, 1], [0, -1, -0.1], 0.2),
  ];
}

function grip(at: Vec3, fingers: Vec3, palm: Vec3, curl: number): HandGrip { return { at, fingers, palm, curl }; }

/**
 * Pracovní póza. `k` převádí metry na souřadnice postavy (1 / měřítko), `t` je čas dechu, `phase` a `gait` krok při
 * tlačení, `move` jeho váha 0–1. Vrací úchopy levé a pravé ruky, na které podrobná postava dotáhne zápěstí a prsty.
 */
export function workPose(d: AvatarDims, state: WorkState, work: WorkPose | null, k: number, t: number, phase: number, gait: GaitParams, move: number, out: PoseOut): [HandGrip, HandGrip] {
  const w = work ?? NONE, h = d.height / 1.75, r = out.rot, breath = Math.sin(t * 1.5);
  const thigh = d.hipY - d.kneeY, shin = d.kneeY - d.ankleY;
  r.fill(0);
  out.pelvisZ = 0;
  let grips: [HandGrip, HandGrip], elbowY = -0.6, elbowX = 0;
  switch (state) {
    case 'lie': {
      const top = (w.surface ?? 0.65) * k, hip = top + 0.128 * h, belly = w.handsOn === 'belly';
      out.pelvisY = hip - d.hipY;
      r[BONE.PELVIS * 3] = -Math.PI / 2;
      r[BONE.CHEST * 3] = -0.02 + 0.012 * breath;
      r[BONE.HEAD * 3] = 0.17 - 0.012 * breath;
      for (let side = 0; side < 2; side++) {
        legTo(d, side, hip, 0, top - d.heelZ + 0.03 * h, d.hipY - d.ankleY - 0.004, -Math.PI / 2 + 0.22, -Math.PI / 2, out);
        // špičky se vleže rozevřou do stran
        r[(THIGHS[side] + 2) * 3 + 1] = side ? -0.32 : 0.32;
        r[THIGHS[side] * 3 + 2] = side ? -0.05 : 0.05;
      }
      const rise = 0.007 * h * breath;
      grips = belly
        ? [grip([0.05 * h, top + 0.262 * h + rise, -0.15 * h], [-0.95, 0, 0.3], [0, -1, 0], 0.15), grip([-0.05 * h, top + 0.25 * h + rise, -0.05 * h], [0.95, 0, 0.3], [0, -1, 0], 0.15)]
        : [grip([0.3 * h, top + 0.05 * h, 0.12 * h], [0, 0, 1], [0, -1, 0], 0.2), grip([-0.3 * h, top + 0.05 * h, 0.12 * h], [0, 0, 1], [0, -1, 0], 0.2)];
      elbowY = 0.35; elbowX = 1;
      break;
    }
    case 'sitSupport': {
      const hip = 0.105 * h;
      out.pelvisY = hip - d.hipY;
      r[BONE.PELVIS * 3] = -0.3;
      r[BONE.SPINE * 3] = 0.14;
      r[BONE.CHEST * 3] = 0.06 + 0.012 * breath;
      r[BONE.HEAD * 3] = 0.16;
      for (let side = 0; side < 2; side++) {
        const far = (side ? 0.62 : 0.72) * h;
        legTo(d, side, hip, 0, d.ankleY, far, 0, -0.3, out);
        r[THIGHS[side] * 3 + 1] = (side ? -1 : 1) * (w.apart ?? 0.16);
      }
      grips = [grip([0.05 * h, hip + 0.16 * h, 0.2 * h], [-0.9, -0.1, 0.35], [0, -1, 0], 0.2), grip([-0.05 * h, hip + 0.135 * h, 0.17 * h], [0.9, -0.1, 0.35], [0, -1, 0], 0.2)];
      break;
    }
    case 'kneel': {
      const down: Vec3 = [0, -0.45, 1], onto: Vec3 = [0, -1, -0.3], one = w.knees === 1, knee = 0.062 * h;
      grips = [grip([0.08 * h, 0.24 * h, 0.48 * h], down, onto, 0.1), grip([-0.08 * h, 0.24 * h, 0.44 * h], down, onto, 0.1)];
      aim(grips, w, k);
      // předklon vyvažují boky: jdou dozadu nad paty
      const sit = (lean: number) => -0.12 - 0.42 * Math.max(0, lean);
      const pelvis = (lean: number): [number, number] => [knee + thigh * Math.cos(sit(lean)) - d.hipY, thigh * Math.sin(sit(lean))];
      const lean = reachLean(d, pelvis, grips, 0.08, 1.35), a = sit(lean);
      [out.pelvisY, out.pelvisZ] = pelvis(lean);
      bend(lean, out);
      r[BONE.CHEST * 3] += 0.008 * breath;
      const p = r[BONE.PELVIS * 3];
      for (let side = 0; side < 2; side++) {
        const T = THIGHS[side] * 3;
        if (one && side === 0) {
          legTo(d, 0, d.hipY + out.pelvisY, out.pelvisZ, d.ankleY, out.pelvisZ + thigh * 1.02, 0, p, out);
          r[T + 1] = 0.16;
          continue;
        }
        // holeň leží na zemi, chodidlo stojí na špičce
        const toe = 1.15, ankle = d.ankleY * Math.cos(toe) + d.ballZ * Math.sin(toe) + 0.047 * h, s = Math.PI / 2 + Math.asin(Math.min(0.6, (ankle - knee) / shin));
        r[T] = a - p; r[T + 1] = side ? -0.07 : 0.07;
        r[T + 3] = s - a; r[T + 6] = toe - s;
      }
      break;
    }
    case 'push': {
      idlePose(d, t, standing);
      if (move > 0) blendPose(standing, gaitPose(d, phase, gait, out), move, out);
      else { out.pelvisY = standing.pelvisY; r.set(standing.rot); }
      const over: Vec3 = [0, 0.15, 1];
      grips = [grip([0.21 * h, 0.95 * k, 0.45 * k], over, [0, -1, 0.15], 0.95), grip([-0.21 * h, 0.95 * k, 0.45 * k], over, [0, -1, 0.15], 0.95)];
      aim(grips, w, k);
      // ramena drží nad madlem, trup se s krokem nenatáčí
      const legs = r[BONE.PELVIS * 3], lean = reachLean(d, () => [out.pelvisY, 0], grips, w.reverse ? 0.02 : lerp(0.05, 0.16, move), 0.7);
      const headYaw = r[BONE.HEAD * 3 + 1] * (1 - move), yaw = r[BONE.PELVIS * 3 + 1];
      bend(lean, out);
      r[BONE.CHEST * 3 + 1] = -yaw; r[BONE.HEAD * 3 + 1] = headYaw + (w.reverse ? 0.5 * move * smoothstep(0.2, 0.9, Math.sin(t * 0.9)) : 0);
      for (const T of THIGHS) r[T * 3] += legs - r[BONE.PELVIS * 3];
      break;
    }
    case 'hose': case 'tool': {
      const heavy = state === 'tool', drop = (heavy ? 0.075 : 0.05) * h;
      out.pelvisY = -drop;
      if (heavy) {
        const sway = 0.006 * h * Math.sin(t * 1.1);
        grips = [grip([0.1 * h, 1.02 * h + sway, 0.46 * h], [-0.8, -0.1, 0.5], [0, 1, 0], 0.95), grip([-0.17 * h, 0.98 * h + sway, 0.2 * h], [0.2, 0.2, 1], [1, 0, 0], 0.95)];
      } else {
        // proudnice: pravá ruka u boku drží zadní konec, levá podpírá hlavici ve směru proudu
        const yaw = Math.max(-0.7, Math.min(0.7, w.yaw ?? 0)), pitch = Math.max(-0.5, Math.min(1, w.pitch ?? 0));
        const dir: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)], back: Vec3 = [-0.1 * h, 1.1 * h, 0.24 * h];
        const side: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)], up: Vec3 = [-dir[1] * Math.sin(yaw), Math.cos(pitch), -dir[1] * Math.cos(yaw)];
        grips = [grip([back[0] + dir[0] * 0.33 * h, back[1] + dir[1] * 0.33 * h, back[2] + dir[2] * 0.33 * h], [-side[0], -side[1], -side[2]], up, 0.9),
          grip(back, [side[0] * 0.7 + dir[0] * 0.7, dir[1] * 0.7, side[2] * 0.7 + dir[2] * 0.7], [-up[0], -up[1], -up[2]], 0.9)];
        r[BONE.HEAD * 3 + 1] = yaw * 0.7;
      }
      aim(grips, w, k);
      // nástroj táhne dopředu, tělo ho vyvažuje mírným záklonem; proti tlaku vody se opírá dopředu
      const lean = reachLean(d, () => [-drop, 0], grips, heavy ? -0.06 : 0.12, 0.9), look = r[BONE.HEAD * 3 + 1];
      bend(lean, out);
      r[BONE.CHEST * 3] += 0.01 * breath;
      r[BONE.HEAD * 3] = heavy ? 0.2 - lean * 0.45 : -lean * 0.9 - (w.pitch ?? 0) * 0.45;
      r[BONE.HEAD * 3 + 1] = look;
      const wide = heavy ? 0.17 : 0.15;
      for (let side = 0; side < 2; side++) {
        const T = THIGHS[side] * 3, sign = side ? -1 : 1;
        legTo(d, side, d.hipY - drop + 0.006 * h, 0, d.ankleY, (side ? -0.2 : 0.2) * h * (heavy ? 0.6 : 1), 0, r[BONE.PELVIS * 3], out);
        r[T + 1] = sign * 0.2; r[T + 2] = sign * wide; r[T + 8] = -sign * wide;
      }
      break;
    }
  }
  if (state === 'lie' || state === 'sitSupport') aim(grips, w, k);
  const p = r[BONE.PELVIS * 3], s = r[BONE.SPINE * 3], c = r[BONE.CHEST * 3], sh = shoulderPos(d, out.pelvisY, out.pelvisZ, p, s, c);
  for (let side = 0; side < 2; side++)
    armToGrip(d, side, [(side ? -1 : 1) * d.shoulderX, sh[0], sh[1]], grips[side].at, p + s + c, state === 'lie' ? 0 : -1, out, elbowY, elbowX);
  return grips;
}

/** zadané body rukou místo výchozích */
function aim(grips: [HandGrip, HandGrip], w: WorkPose, k: number): void {
  const { leftHand: l, rightHand: r } = w;
  if (l) grips[0].at = [l[0] * k, l[1] * k, l[2] * k];
  if (r) grips[1].at = [r[0] * k, r[1] * k, r[2] * k];
  if (w.turn) { Object.assign(grips[0], w.turn[0]); Object.assign(grips[1], w.turn[1]); }
}
