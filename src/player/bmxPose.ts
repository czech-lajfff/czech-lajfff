import { armToGrip, BONE, legToHold, rotYZ, shoulderPos, type AvatarDims, type PoseOut } from './avatarPose';
import { BMX_CRANK, BMX_GRIP, BMX_PEDAL_TOP, BMX_SEAT, bmxFootPitch, bmxPedal, bmxSteerPoint } from './bmxRig';
import type { HandGrip } from './crewPose';

export interface BmxRide {
  /** úhel klik (rad), viz `bmxPedal` */
  crank: number;
  /** natočení řídítek (rad, kladné doleva) */
  steer: number;
  /** 0 sedí, 1 stojí v pedálech */
  stand: number;
  /** 0 volná jízda s klikami vodorovně, 1 šlape */
  effort: number;
  /** 0 na zemi, 1 ve skoku: kolo přitažené k tělu */
  tuck: number;
  /** barspin: ruce pustí řídítka (0–1); tailwhip: nohy se zvednou nad rám (0–1) */
  handsOff: number;
  feetOff: number;
}
export const BMX_COAST: BmxRide = { crank: 0, steer: 0, stand: 1, effort: 0, tuck: 0, handsOff: 0, feetOff: 0 };

const mix = (a: number, b: number, w: number): number => a + (b - a) * w;

/**
 * Jezdec na BMX: nohy na skutečných pedálech, dlaně na gripech a trup v předklonu, při kterém zůstanou lokty pokrčené.
 * Počátek postavy je na zemi pod středovou osou, `k` = metry na měřítko kostry. Vrací úchopy pro podrobné ruce.
 */
export function bmxPose(d: AvatarDims, ride: BmxRide, k: number, time: number, out: PoseOut): [HandGrip, HandGrip] {
  const r = out.rot, h = d.height / 1.75;
  r.fill(0);
  const feet = [0, 1].map((side) => {
    const [x, y, z] = bmxPedal(ride.crank, side), pitch = bmxFootPitch(ride.crank, side);
    const [ay, az] = rotYZ(d.ankleY, -d.ballZ, pitch);
    return { pitch, at: [x * k, (y + BMX_PEDAL_TOP + 0.2 * ride.feetOff) * k + ay, (z - BMX_CRANK[1]) * k + az] as [number, number, number] };
  });
  // kyčle: v sedle, nebo nad pedály; při šlapání víc vpředu, ve skoku se kolo přitáhne k tělu
  const standY = BMX_CRANK[0] * k + mix(mix(0.75, 0.71, ride.effort), 0.6, ride.tuck) * h, standZ = mix(mix(-0.12, 0, ride.effort), -0.16, ride.tuck) * h;
  let hy = mix(BMX_SEAT[0] * k + 0.055 * d.height, standY, ride.stand);
  const hz = mix((BMX_SEAT[1] - BMX_CRANK[1]) * k, standZ, ride.stand) - 0.01 * h * Math.sin(time * 1.3) * ride.stand * (1 - ride.effort);
  // dolní noha nesmí být propnutá
  const reach = (d.hipY - d.ankleY) * 0.97;
  for (const f of feet) hy = Math.min(hy, f.at[1] + Math.sqrt(Math.max(0, reach ** 2 - (hz - f.at[2]) ** 2 - (Math.abs(f.at[0]) - d.hipX) ** 2)));
  out.pelvisY = hy - d.hipY; out.pelvisZ = hz;

  const hold = [0, 1].map((side): [number, number, number] => {
    const s = side ? -1 : 1, [x, y, z] = bmxSteerPoint([s * BMX_GRIP[0], BMX_GRIP[1], BMX_GRIP[2]], ride.steer * (1 - ride.handsOff));
    return [(x + s * 0.1 * ride.handsOff) * k, (y + 0.12 * ride.handsOff) * k, (z - BMX_CRANK[1] - 0.06 * ride.handsOff) * k];
  });
  // předklon: rameno od gripu tak daleko, aby byl loket pokrčený
  const arm = (d.upperArm + d.forearm + d.handLen * 0.5) * mix(0.93, 0.87, ride.stand), mid = [(hold[0][1] + hold[1][1]) / 2, (hold[0][2] + hold[1][2]) / 2], out3 = Math.abs(hold[0][0] - hold[1][0]) / 2 - d.shoulderX;
  const part = (lean: number): [number, number, number] => [lean * 0.45, lean * 0.35, lean * 0.2];
  let lo = 0.2, hi = 1.15;
  for (let i = 0; i < 14; i++) {
    const lean = (lo + hi) / 2, sh = shoulderPos(d, out.pelvisY, hz, ...part(lean));
    if (Math.hypot(sh[0] - mid[0], sh[1] - mid[1], out3) > arm) lo = lean; else hi = lean;
  }
  const lean = (lo + hi) / 2, [pelvis, spine, chest] = part(lean);
  r[BONE.PELVIS * 3] = pelvis; r[BONE.SPINE * 3] = spine; r[BONE.CHEST * 3] = chest;
  r[BONE.HEAD * 3] = -lean * 0.8; // dívá se před kolo
  for (let side = 0; side < 2; side++) legToHold(d, side, hy, hz, feet[side].at, pelvis, 0.16, feet[side].pitch, out);

  const sh = shoulderPos(d, out.pelvisY, hz, pelvis, spine, chest);
  return [0, 1].map((side): HandGrip => {
    const s = side ? -1 : 1;
    armToGrip(d, side, [s * d.shoulderX, sh[0], sh[1]], hold[side], lean, -0.6, out, 0.25, 0.9);
    return { at: hold[side], fingers: [0, -0.6, 0.8], palm: [0, -0.8, -0.6], curl: mix(0.95, 0.35, ride.handsOff) };
  }) as [HandGrip, HandGrip];
}
