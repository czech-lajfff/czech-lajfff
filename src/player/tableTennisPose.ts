// Hráč stolního tenisu: střehový postoj, pálka v pravé ruce a volná levá. Čistá logika bez three.js, úchopy v metrech postavy.
import { armToGrip, blendPose, BONE, gaitPose, legTo, newPose, shoulderPos, type AvatarDims, type GaitParams, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';

type V3 = [number, number, number];
/** od středu dlaně na rukojeti ke středu listu (m) */
export const BLADE_AT = 0.1185;
const LEAN = 0.61, stance = newPose();
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export interface TennisHands { right: HandGrip; left: HandGrip }

/** Natočení pálky: `turn` 1 = forhend, 0 = střeh, −1 = bekhend. `axis` míří od rukojeti do listu, `palm` je líc listu i dlaně. */
export function paddleAim(turn: number): { palm: V3; fingers: V3; axis: V3 } {
  const a = 0.2 + turn * (turn > 0 ? 1.12 : 1.9), palm: V3 = [Math.cos(a), 0, Math.sin(a)], fingers: V3 = [-Math.sin(a), 0, Math.cos(a)];
  const up = cross(fingers, palm), c = Math.cos(LEAN), s = Math.sin(LEAN);
  return { palm, fingers, axis: [up[0] * c + fingers[0] * s, up[1] * c + fingers[1] * s, up[2] * c + fingers[2] * s] };
}

/** úchop pravé ruky, při kterém má střed listu polohu `blade` */
export function paddleGrip(blade: V3, turn: number): HandGrip {
  const { palm, fingers, axis } = paddleAim(turn);
  return { at: [blade[0] - axis[0] * BLADE_AT, blade[1] - axis[1] * BLADE_AT, blade[2] - axis[2] * BLADE_AT], fingers, palm, curl: 0.92 };
}

export function tennisPose(d: AvatarDims, hands: TennisHands, phase: number, gait: GaitParams, moving: number, out: PoseOut): [HandGrip, HandGrip] {
  const r = stance.rot, h = d.height / 1.75;
  r.fill(0);
  stance.pelvisY = -0.07 * h; stance.pelvisZ = -0.06 * h;
  r[BONE.PELVIS * 3] = 0.1; r[BONE.SPINE * 3] = 0.12; r[BONE.CHEST * 3] = 0.05; r[BONE.HEAD * 3] = -0.14;
  // k míčku daleko nad stolem nebo nízko se hráč předkloní, sama paže tam nedosáhne
  const [, gy, gz] = hands.right.at, lean = Math.max(0, Math.min(0.5, (gz / h - 0.46) * 1.5 + Math.max(0, 0.98 - gy / h) * 1.1));
  r[BONE.SPINE * 3] += lean * 0.6; r[BONE.CHEST * 3] += lean * 0.4; r[BONE.HEAD * 3] -= lean * 0.75;
  const hy = d.hipY + stance.pelvisY, away = 0.17;
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, T = side ? BONE.R_THIGH : BONE.L_THIGH;
    legTo(d, side, hy, stance.pelvisZ, hy - (hy - d.ankleY) / Math.cos(away), (side ? -0.07 : 0.05) * h, 0, r[BONE.PELVIS * 3], stance);
    r[T * 3 + 2] = s * away; r[(T + 2) * 3 + 2] = -s * away;
  }
  if (moving > 0) blendPose(stance, gaitPose(d, phase, gait, out), moving * 0.8, out);
  else { out.pelvisY = stance.pelvisY; out.pelvisZ = stance.pelvisZ; out.rot.set(r); }
  const o = out.rot;
  for (const b of [BONE.PELVIS, BONE.SPINE, BONE.CHEST]) o[b * 3 + 1] = o[b * 3 + 2] = 0;
  const p = o[BONE.PELVIS * 3], s = o[BONE.SPINE * 3], c = o[BONE.CHEST * 3], sh = shoulderPos(d, out.pelvisY, out.pelvisZ, p, s, c);
  // pálka drží v dlani i tam, kam paže nedosáhne: úchop se přitáhne na její dosah
  const reach = (d.upperArm + d.forearm + d.handLen * 0.5) * 0.985;
  const [left, right] = [hands.left, hands.right].map((g, side): HandGrip => {
    const at: V3 = [side ? -d.shoulderX : d.shoulderX, sh[0], sh[1]], v = g.at.map((x, i) => x - at[i]) as V3, l = Math.hypot(...v), w = l > reach ? reach / l : 1;
    const grip: HandGrip = { ...g, at: [at[0] + v[0] * w, at[1] + v[1] * w, at[2] + v[2] * w] };
    armToGrip(d, side, at, [...grip.at], p + s + c, -0.6, out, -0.8, 0.5);
    return grip;
  });
  return [left, right];
}
