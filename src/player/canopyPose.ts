// Pod vrchlíkem: ruce na řidičkách u nosných popruhů, pasažér tandemu se drží postroje na hrudi. Souřadnice postavy.
import { armToGrip, BONE, skydivePose, type AvatarDims, type PoseOut } from './avatarPose';
import type { GripTurn, HandGrip } from './crewPose';

type V3 = [number, number, number];
const unit = (d: AvatarDims): number => d.height / 1.75;
/** stažení levé a pravé řidičky: 0 = nahoře u popruhů, 1 = plná brzda, ruce u boků */
export type TogglePull = readonly [number, number];
/** poutko řidičky v dlani (levá +x); dolů jde ruka obloukem vedle ramene */
export const canopyToggle = (d: AvatarDims, side: 0 | 1, pull = 0): V3 => {
  const h = unit(d), up = d.shoulderY + 0.31 * h, low = d.hipY + 0.06 * h, out = Math.sin(Math.PI * pull);
  return [(side ? -1 : 1) * (0.27 + 0.05 * pull + 0.09 * out) * h, up + (low - up) * pull, (0.07 + 0.03 * pull + 0.14 * out) * h];
};
/** natočení dlaně: nahoře drží poutko prsty vzhůru, u boku ho tlačí dolů */
export const toggleTurn = (side: 0 | 1, pull: number): GripTurn => {
  const s = side ? -1 : 1, a = Math.min(1, Math.max(0, pull)) * 1.45, c = Math.cos(a), n = Math.sin(a);
  return { fingers: [-s * 0.15, 0.95 * c - 0.1 * n, 0.2 * c + n], palm: [0, -0.2 * c - n, 0.98 * c - 0.1 * n], curl: 0.95 };
};
/** kde nosný popruh vychází z postroje na rameni a kde se na něj vážou šňůry */
export const riserPoints = (d: AvatarDims, side: 0 | 1, front: boolean): [V3, V3] => {
  const s = side ? -1 : 1, h = unit(d);
  return [[s * 0.085 * h, d.shoulderY + 0.015 * h, (front ? 0.02 : -0.035) * h], [s * 0.25 * h, d.shoulderY + 0.53 * h, (front ? 0.06 : -0.07) * h]];
};

/** Pád nebo let pod vrchlíkem, `phase` 0 = sám, 1 = cestující tandemu, 2 = instruktor za ním: nohy a hlavy jdou od sebe, aby se neprolínaly. Desetinná část 0–0,99 = zvednuté nohy před dosednutím v sedě. */
export function jumpPose(open: boolean, phase: number, out: PoseOut): PoseOut {
  const role = Math.floor(phase), up = open ? (phase - role) / 0.99 : 0;
  skydivePose(open, out);
  if (!role) return out;
  const r = out.rot, passenger = role === 1, [head, thigh, shin, apart] = open ? (passenger ? [0.16, -0.5, 0.42, 0] : [0.02, 0.06, 0.3, 0.1]) : (passenger ? [-0.06, -0.3, 0.7, 0] : [-0.3, 0.02, 0.85, 0.2]);
  r[BONE.HEAD * 3] = head;
  r[BONE.L_THIGH * 3] = r[BONE.R_THIGH * 3] = thigh + ((passenger ? -1.45 : -0.75) - thigh) * up;
  r[BONE.L_SHIN * 3] = r[BONE.R_SHIN * 3] = shin + ((passenger ? 0.35 : 0.5) - shin) * up;
  const wide = apart + ((passenger ? 0 : 0.42) - apart) * up;
  r[BONE.L_THIGH * 3 + 2] = wide; r[BONE.R_THIGH * 3 + 2] = -wide;
  return out;
}

export function canopyPose(d: AvatarDims, phase: number, out: PoseOut, pull: TogglePull = [0, 0]): [HandGrip, HandGrip] {
  jumpPose(true, phase, out);
  const passenger = Math.floor(phase) === 1;
  const h = unit(d), grips = ([0, 1] as const).map((side): HandGrip => {
    const s = side ? -1 : 1, at: V3 = passenger ? [s * 0.09 * h, d.chestY + 0.1 * h, 0.17 * h] : canopyToggle(d, side, pull[side]);
    armToGrip(d, side, [s * d.shoulderX, d.shoulderY, 0], at, 0, passenger ? -0.2 : 0.3, out, passenger ? -1 : -0.4, passenger ? 0.4 : 1);
    return passenger ? { at, fingers: [-s * 0.55, 0.8, 0.1], palm: [0, 0.1, -1], curl: 0.85 } : { at, ...toggleTurn(side, pull[side]) };
  });
  return [grips[0]!, grips[1]!];
}
