// Vodák v kajaku a na boku raftu: trup se natáčí za záběrem a obě dlaně drží žerď tam, kde ji má `vehicles/paddleStroke.ts`.
import type { HandGrip } from './crewPose';
import { armToHold, BONE, legTo, legToHold, type AvatarDims, type PoseOut } from './avatarPose';

type Vec3 = [number, number, number];
export interface PaddleRig {
  /** levá a pravá dlaň vůči počátku postavy (m) */
  grips: readonly [Readonly<Vec3>, Readonly<Vec3>];
  /** sedí na boku raftu (1 levý, −1 pravý, mezi tím přesedá); jinak v kokpitu kajaku */
  bench?: number;
}

/** otočení kosti s úhly x a y (three.js XYZ): Rx · Ry */
const turn = (v: Vec3, x: number, y: number): Vec3 => {
  const a = v[0] * Math.cos(y) + v[2] * Math.sin(y), c = v[2] * Math.cos(y) - v[0] * Math.sin(y);
  return [a, v[1] * Math.cos(x) - c * Math.sin(x), v[1] * Math.sin(x) + c * Math.cos(x)];
};
const unturn = (v: Vec3, x: number, y: number): Vec3 => {
  const b = v[1] * Math.cos(x) + v[2] * Math.sin(x), c = v[2] * Math.cos(x) - v[1] * Math.sin(x);
  return [v[0] * Math.cos(y) - c * Math.sin(y), b, c * Math.cos(y) + v[0] * Math.sin(y)];
};
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const HOLD = { along: -0.012, off: -0.008, curl: 0.12, ends: 0.6, slant: 0.5 };
/**
 * Úchop žerdi kajaku pro podrobnou postavu: nadhmat, prsty jdou přes žerď dopředu a zavřou se kolem ní. Osa žerdi míří od pravé
 * ruky k levé, takže se dlaň nepřetočí ani u strmého pádla. Tyč leží šikmo přes dlaň (`slant`, rad): klouby prstů nejsou v rovné řadě a malíček by ji
 * jinak minul. Hodnoty `HOLD` jsou naměřené ze sítě rukou všech dospělých postav.
 */
export function paddleGrips(rig: PaddleRig): [HandGrip, HandGrip] {
  const [l, r] = rig.grips, a: Vec3 = [l[0] - r[0], l[1] - r[1], l[2] - r[2]], n = Math.hypot(...a) || 1, [x, y, z] = [a[0] / n, a[1] / n, a[2] / n];
  const m = Math.hypot(1 - z * z, x * z, y * z) || 1, fingers: Vec3 = [-x * z / m, -y * z / m, (1 - z * z) / m];
  const palm: Vec3 = [y * fingers[2] - z * fingers[1], z * fingers[0] - x * fingers[2], x * fingers[1] - y * fingers[0]];
  return [0, 1].map((side): HandGrip => {
    // prsty obou rukou se stáčejí k palci, tedy k druhé ruce
    const lean = Math.sin(HOLD.slant) * (side ? 1 : -1), along = Math.cos(HOLD.slant), aim = fingers.map((v, i) => v * along + [x, y, z][i] * lean) as Vec3;
    return { at: rig.grips[side].map((v, i) => v + HOLD.along * aim[i] + HOLD.off * palm[i]) as Vec3, fingers: aim, palm, curl: HOLD.curl, ends: HOLD.ends, elbow: [side ? -1 : 1, -0.45, 0.25] };
  }) as [HandGrip, HandGrip];
}

export function paddlePose(d: AvatarDims, rig: PaddleRig, t: number, out: PoseOut, scale = 1): PoseOut {
  out.rot.fill(0);
  const r = out.rot, [left, right] = rig.grips, raft = rig.bench !== undefined, hy = 0.055 * d.height;
  out.pelvisY = hy - d.hipY; out.pelvisZ = 0;
  // rameno u ruky, která sahá dopředu, jde s ní; hlava dál hledí po směru plavby
  const yaw = -Math.asin(Math.max(-0.62, Math.min(0.62, (left[2] - right[2]) / 0.75)));
  const reach = Math.max(0, Math.max(left[2], right[2]) - 0.42), low = Math.max(0, 0.32 - Math.min(left[1], right[1]));
  // Když se horní dlaň vrací blízko vesty, vysoký vodák se narovná. Na raftu se dál naklání přes bok.
  const upright = raft ? 0 : Math.max(0, d.height * scale - 1.6) * Math.max(0, Math.min(1, (0.4 - Math.min(left[2], right[2])) / 0.1));
  const pelvis = 0.08, spine = 0.12 - upright + 0.35 * Math.min(0.5, reach + low), chest = 0.04 + Math.sin(t * 2.2) * 0.008;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine; r[BONE.SPINE * 3 + 1] = yaw * 0.45;
  r[BONE.CHEST * 3] = chest; r[BONE.CHEST * 3 + 1] = yaw * 0.55;
  r[BONE.HEAD * 3] = -(pelvis + spine + chest) * 0.8; r[BONE.HEAD * 3 + 1] = -yaw * 0.85;
  const inPelvis = (v: Vec3): Vec3 => turn(v, pelvis, 0), inSpine = (v: Vec3): Vec3 => inPelvis(turn(v, spine, yaw * 0.45)), inChest = (v: Vec3): Vec3 => inSpine(turn(v, chest, yaw * 0.55));
  const toChest = (v: Vec3): Vec3 => unturn(unturn(unturn(v, pelvis, 0), spine, yaw * 0.45), chest, yaw * 0.55);
  const root = add(add([0, hy, 0], inPelvis([0, d.beltY - d.hipY, 0])), inSpine([0, d.chestY - d.beltY, 0]));
  for (let side = 0; side < 2; side++) {
    const sign = side ? -1 : 1;
    armToHold(d, side, add(root, inChest([sign * d.shoulderX, d.shoulderY - d.chestY, 0])), side ? right : left, toChest, out);
    if (raft) {
      // chodidla na podlaze raftu před sedákem, uvnitř mezi válci
      const inward = -rig.bench! * 0.24;
      legToHold(d, side, hy, 0, [inward + sign * 0.13, -0.3 + d.ankleY, 0.4 + 0.04 * sign * rig.bench!], pelvis, 0.12, 0, out);
    } else {
      // Nohy leží téměř natažené v trupu pod palubou, kolena se jen mírně zvednou.
      legTo(d, side, hy, 0, 0.05 * d.height, 0.999 * (d.hipY - d.ankleY), 0, pelvis, out);
      r[(side ? BONE.R_THIGH : BONE.L_THIGH) * 3 + 1] = -sign * 0.035;
    }
  }
  return out;
}
