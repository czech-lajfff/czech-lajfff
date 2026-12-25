// Sed na kolotočovém koni: rozkročené nohy ve třmenech a obě ruce na tyči před sedlem. Čistá logika jako avatarPose.ts;
// míry koně jsou v attractions/carouselHorse.ts, počátek postavy je vrchol sedla. Test tests/unit/carousel.test.ts.
import { armToGrip, BONE, legToHold, shoulderPos, type AvatarDims, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';

/** tyč (z), výška levé a pravé ruky na ní a třmen vůči sedlu (m) */
export interface HorseRig { pole: number; hands: readonly [number, number]; stirrup: readonly [number, number, number] }
export const HORSE_RIG: HorseRig = { pole: 0.27, hands: [0.5, 0.38], stirrup: [0.245, -0.53, 0.07] };

/** `k` převádí metry na souřadnice postavy, `t` je čas dechu. Vrací úchopy pro podrobnou postavu. */
export function horsePose(d: AvatarDims, k: number, t: number, out: PoseOut, rig: HorseRig = HORSE_RIG): [HandGrip, HandGrip] {
  const r = out.rot, hip = 0.06 * d.height, breath = 0.008 * Math.sin(t * 1.6);
  r.fill(0);
  out.pelvisY = hip - d.hipY; out.pelvisZ = 0;
  const pelvis = 0.03, spine = 0.02, chest = 0.03 + breath, torso = pelvis + spine + chest;
  r[BONE.PELVIS * 3] = pelvis; r[BONE.SPINE * 3] = spine; r[BONE.CHEST * 3] = chest; r[BONE.HEAD * 3] = -torso * 0.85;
  const [sy, sz] = shoulderPos(d, out.pelvisY, 0, pelvis, spine, chest), [x, y, z] = rig.stirrup;
  const grips = [0, 1].map((side): HandGrip => {
    const s = side ? -1 : 1;
    // bříško chodidla na třmenu; koleno i špička míří mírně ven, kotník je proto blíž koni
    legToHold(d, side, hip, 0, [s * (x - 0.05) * k, y * k + d.ankleY, z * k - d.ballZ], pelvis, 0.5, -0.08, out);
    const at: HandGrip['at'] = [s * 0.022 * k, rig.hands[side] * k, (rig.pole - 0.022) * k];
    armToGrip(d, side, [s * d.shoulderX, sy, sz], at, torso, -0.4, out, -1, 0.5);
    // podrobná ruka (jen Ultra) stojí vedle tyče a prsty ji obejmou zepředu; hodnoty vyšly ze sítě ruky proti tyči
    return { at: [s * 0.006 * k, at[1], (rig.pole + 0.033) * k], fingers: [-s * 0.35, 0.05, 1], palm: [-s, 0, -0.3], curl: 1.8 };
  });
  return [grips[0], grips[1]];
}
