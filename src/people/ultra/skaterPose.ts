// Bruslař z davu v podrobné podobě: dlouhý skluz na pokrčené noze pod těžištěm, druhá se opře hranou nože šikmo do
// strany, dotáhne odraz, zvedne se a vrátí pod tělo. Fáze a průběh odrazu jsou stejné jako u jednodušší postavy (rig.ts).
import { BONE, legToHold, type AvatarDims, type PoseOut } from '../../player/avatarPose';
import { skateFoot, skateLift, skatePush } from '../rig';

const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** `skill` 0 = začátečník: vzpřímený, drobné kroky a ruce od těla, 1 = jistý bruslař */
export function skaterPose(d: AvatarDims, phase: number, skill: number, out: PoseOut): PoseOut {
  const r = out.rot, h = d.height, sway = Math.sin(phase - 0.3);
  r.fill(0);
  out.pelvisY = -h * (mix(0.022, 0.042, skill) + 0.006 * Math.cos(2 * phase));
  out.pelvisZ = -h * mix(0.008, 0.032, skill);
  const pelvis = mix(0.05, 0.16, skill);
  r[BONE.PELVIS * 3] = pelvis;
  r[BONE.SPINE * 3] = mix(0.05, 0.13, skill);
  r[BONE.SPINE * 3 + 2] = -0.07 * sway;
  r[BONE.CHEST * 3] = mix(0.03, 0.08, skill);
  r[BONE.HEAD * 3] = mix(-0.02, -0.28, skill);
  r[BONE.HEAD * 3 + 2] = 0.05 * sway;
  // rameno na straně odrazové nohy jde s paží dopředu
  const turn = 0.13 * skill * Math.cos(TAU * (skateFoot(phase, true) - 0.57));
  r[BONE.CHEST * 3 + 1] = turn; r[BONE.HEAD * 3 + 1] = -0.8 * turn;
  for (let side = 0; side < 2; side++) {
    const s = side ? -1 : 1, u = skateFoot(phase, side === 1), push = skatePush(u), air = skateLift(u), back = air * (1 - push);
    const x = mix(mix(0.05, 0.016, skill), mix(0.085, 0.205, skill), push);
    const y = d.ankleY - 0.006 * h * push + air * h * mix(0.012, 0.05, skill);
    const z = mix(0.016, mix(-0.02, -0.085, skill), push) - mix(0.02, 0.11, skill) * back;
    legToHold(d, side, d.hipY + out.pelvisY, out.pelvisZ, [s * h * x, y, h * z], pelvis, mix(0.12, 0.16, skill) + 0.42 * push * mix(0.4, 1, skill), 0.45 * back * skill, out);
    const U = (side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM) * 3, swing = Math.cos(TAU * (u - 0.57)) * mix(0.12, 1, skill);
    // paže se kývou i trochu přes tělo; začátečník balancuje s rukama od těla
    r[U] = mix(-0.3, -0.12, skill) - pelvis - 0.5 * swing;
    r[U + 1] = -s * 0.22 * Math.max(0, swing);
    r[U + 2] = s * (mix(0.62, 0.2, skill) - 0.1 * swing + (1 - skill) * 0.08 * Math.sin(phase * 2 + side));
    r[U + 3] = mix(-0.42, -0.55, skill) - 0.25 * swing;
  }
  return out;
}
