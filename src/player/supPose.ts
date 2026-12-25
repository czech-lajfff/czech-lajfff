// Pádlování na prkně vstoje a vkleče: trup se otáčí a předklání tak, aby obě dlaně zůstaly na pádle po celý záběr.
import { armToHold, BONE, legTo, type AvatarDims, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';
import type { SupGrip } from '../vehicles/supPaddle';

type V3 = [number, number, number];
/** otočení kosti s úhly x a y (three.js XYZ): Rx · Ry a zpět */
const turn = (v: V3, x: number, y: number): V3 => {
  const a = v[0] * Math.cos(y) + v[2] * Math.sin(y), c = v[2] * Math.cos(y) - v[0] * Math.sin(y);
  return [a, v[1] * Math.cos(x) - c * Math.sin(x), v[1] * Math.sin(x) + c * Math.cos(x)];
};
const unturn = (v: V3, x: number, y: number): V3 => {
  const b = v[1] * Math.cos(x) + v[2] * Math.sin(x), c = v[2] * Math.cos(x) - v[1] * Math.sin(x);
  return [v[0] * Math.cos(y) - c * Math.sin(y), b, c * Math.cos(y) + v[0] * Math.sin(y)];
};
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** bez pádla z prkna (vzdálený člověk, náhled) ho drží v klidu vpravo vedle těla */
export const SUP_IDLE: SupGrip = { hands: [[-0.3, 1.42, 0.31], [-0.4, 0.95, 0.35]], shaft: [0.13, 0.99, -0.05], top: [1, 0] };

export function supPose(d: AvatarDims, kneeling: boolean, grip: SupGrip, k: number, out: PoseOut): [HandGrip, HandGrip] {
  out.rot.fill(0);
  const r = out.rot, h = d.height / 1.75, hands = grip.hands.map((g): V3 => [g[0] * k, g[1] * k, g[2] * k]), reach = (d.upperArm + d.forearm + d.handLen * 0.5) * 0.965;
  // rameno u ruky, která sahá dopředu, jde s ní; hlava dál hledí po směru plavby
  const yaw = -Math.max(-0.6, Math.min(0.6, (hands[0][2] - hands[1][2]) * 2.2)) * (grip.top[0] - grip.top[1]) ** 2;
  const solve = (lean: number) => {
    const hy = (kneeling ? 0.38 * h : d.hipY - (0.045 + lean * 0.05) * h), hz = (kneeling ? -0.03 * d.height : 0) - lean * 0.2 * h;
    const pelvis = lean * 0.5, spine = lean * 0.3 + (kneeling ? 0.1 : 0), chest = lean * 0.2;
    const inPelvis = (v: V3): V3 => turn(v, pelvis, 0), inSpine = (v: V3): V3 => inPelvis(turn(v, spine, yaw * 0.5)), inChest = (v: V3): V3 => inSpine(turn(v, chest, yaw * 0.5));
    const root = add(add([0, hy, hz], inPelvis([0, d.beltY - d.hipY, 0])), inSpine([0, d.chestY - d.beltY, 0]));
    const shoulders = [1, -1].map((s) => add(root, inChest([s * d.shoulderX, d.shoulderY - d.chestY, 0])));
    return { hy, hz, pelvis, spine, chest, shoulders, far: Math.max(...shoulders.map((s, i) => Math.hypot(s[0] - hands[i][0], s[1] - hands[i][1], s[2] - hands[i][2]))) };
  };
  // předklon jen takový, aby na pádlo dosáhly obě ruce
  // na začátku záběru se trup za pádlem mírně předkloní
  const rest = 0.12 + Math.max(0, -grip.shaft[2]) * 0.5;
  let lo = rest, hi = 1.05;
  if (solve(lo).far > reach) for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (solve(mid).far > reach) lo = mid; else hi = mid; }
  const { hy, hz, pelvis, spine, chest, shoulders } = solve(solve(rest).far > reach ? hi : rest);
  out.pelvisY = hy - d.hipY; out.pelvisZ = hz;
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = spine; r[BONE.SPINE * 3 + 1] = yaw * 0.5;
  r[BONE.CHEST * 3] = chest; r[BONE.CHEST * 3 + 1] = yaw * 0.5;
  r[BONE.HEAD * 3] = -(pelvis + spine + chest) * 0.82; r[BONE.HEAD * 3 + 1] = -yaw * 0.85;
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, T = side ? BONE.R_THIGH : BONE.L_THIGH;
    if (kneeling) { // kolena na podložce, bérce vzad a nárty na prkně
      r[T * 3] = -0.7 - pelvis; r[T * 3 + 1] = s * 0.08;
      r[(T + 1) * 3] = 2.27; r[(T + 2) * 3] = -Math.PI / 2;
    } else {
      legTo(d, side, hy, hz, d.ankleY, s * 0.02 * h, 0, pelvis, out);
      r[T * 3 + 2] += s * 0.05; r[(T + 2) * 3 + 2] -= s * 0.05;
    }
  }
  const toChest = (v: V3): V3 => unturn(unturn(unturn(v, pelvis, 0), spine, yaw * 0.5), chest, yaw * 0.5);
  return [0, 1].map((side): HandGrip => {
    const s = side ? -1 : 1, at = hands[side], up = grip.shaft, w = grip.top[side];
    armToHold(d, side, shoulders[side], at, toChest, out);
    // na žerdi ji prsty obejmou zevnitř, na hlavici leží dlaň shora
    const ahead = unit(cross([1, 0, 0], up)), round = unit(cross(up, ahead));
    const palm = unit([s * round[0] * (1 - w) - up[0] * w, s * round[1] * (1 - w) - up[1] * w, s * round[2] * (1 - w) - up[2] * w]);
    return { at, fingers: ahead, palm, curl: 0.95 };
  }) as [HandGrip, HandGrip];
}
