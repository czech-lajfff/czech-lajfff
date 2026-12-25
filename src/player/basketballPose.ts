// Basketbalista: vedení míče, nabrání nad hlavu, vypuštění a obrana. Čistá logika bez three.js. Ruce jdou za skutečným
// míčem, nohy při běhu kráčejí. Míry v metrech v soustavě postavy: +x vlevo, +y nahoru, +z dopředu.
import { armToGrip, blendPose, BONE, gaitPose, legTo, newPose, shoulderPos, type AvatarDims, type BasketballPoseAction, type GaitParams, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';

type V3 = [number, number, number];
export interface HeldBall { at: V3; r: number }

/** kam až ruka při driblování klesne za míčem (m od země, postava 1,75 m) a tloušťka dlaně nad míčem */
const LOW = 0.8, PALM = 0.012;
const stance = newPose();
const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix = (a: V3, b: V3, w: number): V3 => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];

/** Výška dlaně nad driblovaným míčem: na vrcholu na něm leží, dolů ho jen doprovodí a pod `LOW` na něj čeká. */
export function dribblePalm(top: number, h: number): number {
  const s = top - LOW * h;
  return LOW * h + (s + Math.hypot(s, 0.03)) / 2 + PALM;
}

/** Dlaň na povrchu míče ve směru `out` od jeho středu; prsty míří co nejvíc nahoru. */
function onBall(ball: HeldBall, out: V3, curl: number, elbow: V3): HandGrip {
  const o = unit(out), r = ball.r + PALM;
  return { at: [ball.at[0] + o[0] * r, ball.at[1] + o[1] * r, ball.at[2] + o[2] * r], palm: [-o[0], -o[1], -o[2]],
    fingers: unit([-o[0] * o[1], 1 - o[1] * o[1], -o[2] * o[1]]), curl, elbow };
}

function blendGrip(a: HandGrip, b: HandGrip, w: number): HandGrip {
  if (w <= 0) return a;
  if (w >= 1) return b;
  return { at: mix(a.at, b.at, w), fingers: unit(mix(a.fingers, b.fingers, w)), palm: unit(mix(a.palm, b.palm, w)), curl: a.curl + (b.curl - a.curl) * w,
    elbow: a.elbow && b.elbow ? unit(mix(a.elbow, b.elbow, w)) : b.elbow };
}

/** `phase`: u nabrání podíl zvednutí míče 0–1, jinak fáze pohupování. Vrací úchopy levé a pravé ruky, na které paže dosáhnou. */
export function basketballPose(d: AvatarDims, action: BasketballPoseAction, phase: number, ball: HeldBall, stride: number, gait: GaitParams, moving: number, out: PoseOut): [HandGrip, HandGrip] {
  const h = d.height / 1.75, q = Math.max(0, Math.min(1, phase)), up = action === 'release' ? 1 : action === 'gather' ? q : 0, r = stance.rot;
  const bend = (action === 'guard' ? 0.062 : 0.085 * (1 - up) + 0.02 * up) * h;
  r.fill(0);
  stance.pelvisY = -bend; stance.pelvisZ = -0.035 * h * (1 - up);
  r[BONE.PELVIS * 3] = 0.08 * (1 - up); r[BONE.SPINE * 3] = 0.15 - 0.13 * up; r[BONE.CHEST * 3] = 0.03 - 0.06 * up;
  r[BONE.HEAD * 3] = -0.82 * (r[BONE.PELVIS * 3] + r[BONE.SPINE * 3] + r[BONE.CHEST * 3]) - 0.12 * up;
  const hy = d.hipY - bend, away = action === 'guard' ? 0.2 : 0.11;
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, T = side ? BONE.R_THIGH : BONE.L_THIGH;
    legTo(d, side, hy, stance.pelvisZ, hy - (hy - d.ankleY) / Math.cos(away), (side ? -0.07 : 0.06) * h, 0, r[BONE.PELVIS * 3], stance);
    r[T * 3 + 2] = s * away; r[(T + 2) * 3 + 2] = -s * away;
  }
  if (moving > 0) blendPose(stance, gaitPose(d, stride, gait, out), moving * (action === 'guard' ? 1 : 0.85), out);
  else { out.pelvisY = stance.pelvisY; out.pelvisZ = stance.pelvisZ; out.rot.set(r); }
  const o = out.rot;
  for (const b of [BONE.PELVIS, BONE.SPINE, BONE.CHEST]) o[b * 3 + 1] = o[b * 3 + 2] = 0;
  const p = o[BONE.PELVIS * 3], s = o[BONE.SPINE * 3], c = o[BONE.CHEST * 3], sh = shoulderPos(d, out.pelvisY, out.pelvisZ, p, s, c);

  const raised = (side: number): V3 => [side ? -0.8 : 0.8, -0.5, 0.35];
  let hands: [HandGrip, HandGrip];
  if (action === 'guard') {
    const sway = 0.02 * Math.sin(q * Math.PI * 2);
    hands = [0, 1].map((side): HandGrip => {
      const k = side ? -1 : 1;
      return { at: [k * 0.44 * h, sh[0] + (0.24 + k * sway) * h, sh[1] + 0.26 * h], fingers: unit([k * 0.15, 1, 0.1]), palm: [0, 0, 1], curl: 0.12, elbow: raised(side) };
    }) as [HandGrip, HandGrip];
  } else if (action === 'release') { // dokončení střely: pravá zůstane za míčem, zápěstí sklopené
    hands = [
      { at: [0.1 * h, sh[0] + 0.42 * h, sh[1] + 0.32 * h], fingers: unit([0, 1, 0.3]), palm: [-1, 0, 0], curl: 0.2, elbow: raised(0) },
      { at: [-0.13 * h, sh[0] + 0.5 * h, sh[1] + 0.32 * h], fingers: unit([0, -0.35, 1]), palm: unit([0, -1, -0.35]), curl: 0.3, elbow: raised(1) },
    ];
  } else {
    const free: HandGrip = { at: [0.3 * h, sh[0] - 0.24 * h, sh[1] + 0.3 * h], fingers: unit([-0.35, 0.25, 1]), palm: unit([-1, -0.2, -0.3]), curl: 0.35, elbow: [0.7, -0.6, -0.4] };
    const push: HandGrip = { at: [ball.at[0], dribblePalm(ball.at[1] + ball.r, h), ball.at[2] - 0.02], fingers: unit([0.1, -0.2, 1]), palm: unit([0, -1, -0.2]), curl: 0.18, elbow: [-0.6, 0.1, -0.8] };
    hands = [blendGrip(free, onBall(ball, [0.9, -0.35, -0.25], 0.22, raised(0)), Math.min(1, up / 0.6)), push];
    if (up > 0) { // pravá přejede po povrchu míče shora za něj a pod něj, nikdy skrz; nízký míč si k ní nejdřív doletí
      const o: V3 = [-0.3 * up, 1 - 1.7 * up, -0.1 - 0.52 * up - 0.6 * Math.sin(Math.PI * up)], lifted = onBall(ball, o, 0.18 + 0.04 * up, unit(mix(push.elbow!, raised(1), up)));
      lifted.at[1] += Math.max(0, push.at[1] - ball.at[1] - ball.r - PALM) * Math.max(0, unit(o)[1]);
      hands[1] = blendGrip(push, lifted, Math.min(1, up / 0.15));
    }
  }
  const reach = (d.upperArm + d.forearm + d.handLen * 0.5) * 0.985, high = action === 'guard' ? 1 : up;
  return hands.map((g, side): HandGrip => {
    const at: V3 = [side ? -d.shoulderX : d.shoulderX, sh[0], sh[1]], v = g.at.map((x, i) => x - at[i]) as V3, l = Math.hypot(...v), w = l > reach ? reach / l : 1;
    const grip: HandGrip = { ...g, at: [at[0] + v[0] * w, at[1] + v[1] * w, at[2] + v[2] * w] };
    armToGrip(d, side, at, [...grip.at], p + s + c, -0.6 + 0.9 * high, out, -0.4 - 0.2 * high, 0.7);
    return grip;
  }) as [HandGrip, HandGrip];
}
