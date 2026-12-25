import { armToGrip, BONE, legToHold, rotYZ, shoulderPos, type AvatarDims, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';

// Lezení po stěně: čtyři končetiny na konkrétních chytech a stupech. Souřadnice postavy (metry / měřítko), stěna je před ní (+z).

type V3 = [number, number, number];
export interface WallClimbTargets {
  /** vršek chytu, na kterém drží levá a pravá ruka */
  hands: readonly [V3, V3];
  /** místo na stupu pod bříškem levého a pravého chodidla */
  feet: readonly [V3, V3];
  /** sevření rukou 0–1; při přehmatu se ruka otevře */
  curl: readonly [number, number];
  /** sklon stěny od svislice (rad): v převisu se trup zaklání s ní */
  slope: number;
  /** vzdálenost stěny před levým a pravým kolenem (z postavy) */
  knees: readonly [number, number];
}

/** kyčle proti výchozí póze: níž a blíž ke stěně */
export const WALL_PELVIS: readonly [number, number] = [-0.025, 0.075];
const SPLAY = 0.8, KNEE_GAP = 0.1, PITCH = -0.1, BEND_Z = -0.35, OUT = 0.7;
/** směr prstů a dlaně: konečky prstů leží za hranou chytu, dlaň je zepředu na něm */
const FINGERS: V3 = [0, 0.8, 0.6], PALM: V3 = [0, -0.6, 0.8];

const torsoOf = (slope: number): [number, number, number] => [0.1 - slope * 0.6, -0.04 - slope * 0.2, 0.08 - slope * 0.1];

/** loket lezce: dolů a od těla, v převisu dál od stěny */
export const wallElbow = (side: number, slope: number): V3 => [(side ? -1 : 1) * OUT, -1, BEND_Z - slope * 1.6];

export function wallShoulder(d: AvatarDims, slope: number): [number, number] {
  const [p, s, c] = torsoOf(slope);
  return shoulderPos(d, WALL_PELVIS[0] * d.height, WALL_PELVIS[1] * d.height, p, s, c);
}

/** kotník nohy, která stojí bříškem na stupu */
export function wallAnkle(d: AvatarDims, side: number, foot: V3): V3 {
  const s = side ? -1 : 1, [y, z] = rotYZ(d.ankleY, -d.ballZ, PITCH);
  return [foot[0] + s * z * Math.sin(SPLAY), foot[1] + y, foot[2] + z * Math.cos(SPLAY)];
}

/** předsazení kolena před osu postavy podle natočení stehna (pořadí YXZ) a pánve */
function kneeZ(d: AvatarDims, side: number, hz: number, pelvis: number, rot: ArrayLike<number>): number {
  const T = (side ? BONE.R_THIGH : BONE.L_THIGH) * 3, l = d.hipY - d.kneeY, x = rot[T]!, y = rot[T + 1]!, z = rot[T + 2]!;
  return hz - l * Math.cos(z) * Math.cos(x) * Math.sin(pelvis) + (-l * Math.sin(z) * Math.sin(y) - l * Math.cos(z) * Math.sin(x) * Math.cos(y)) * Math.cos(pelvis);
}

export function wallClimbPose(d: AvatarDims, t: WallClimbTargets, out: PoseOut): [HandGrip, HandGrip] {
  out.rot.fill(0);
  out.pelvisY = WALL_PELVIS[0] * d.height;
  out.pelvisZ = WALL_PELVIS[1] * d.height;
  const [pelvis, spine, chest] = torsoOf(t.slope), torso = pelvis + spine + chest, sh = wallShoulder(d, t.slope);
  out.rot[BONE.PELVIS * 3] = pelvis;
  out.rot[BONE.SPINE * 3] = spine;
  out.rot[BONE.CHEST * 3] = chest;
  out.rot[BONE.HEAD * 3] = -0.22 - torso * 0.5;
  const grips = [0, 1].map((side): HandGrip => {
    const s = side ? -1 : 1, hand = t.hands[side]!;
    const elbow = wallElbow(side, t.slope);
    armToGrip(d, side, [s * d.shoulderX, sh[0], sh[1]], [hand[0], hand[1], hand[2]], torso, elbow[2], out, elbow[1], s * elbow[0]);
    const ankle = wallAnkle(d, side, t.feet[side]!);
    // pokrčená noha u stěny jde kolenem do strany, aby stěnou neprošlo
    for (let splay = SPLAY; splay < 2; splay += 0.03) {
      legToHold(d, side, d.hipY + out.pelvisY, out.pelvisZ, ankle, pelvis, splay, PITCH, out, SPLAY);
      if (kneeZ(d, side, out.pelvisZ, pelvis, out.rot) < t.knees[side]! - KNEE_GAP) break;
    }
    return { at: [hand[0], hand[1], hand[2]], fingers: [...FINGERS], palm: [...PALM], curl: t.curl[side]!, elbow };
  });
  return [grips[0]!, grips[1]!];
}
