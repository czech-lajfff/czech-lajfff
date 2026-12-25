// Veslař na pramičce: sedí zády k přídi, na začátku záběru se předkloní a ke konci zakloní, obě dlaně drží rukojeti vesel.
import { armToHold, BONE, legTo, ridePose, shoulderPos, type AvatarDims, type PoseOut } from './avatarPose';
import type { HandGrip } from './crewPose';
import { Oars } from '../vehicles/oars';
import { strokePower } from '../vehicles/paddleCraftLogic';

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** vesla veslaře bez vlastní lodi (vzdálený člověk, náhled): stav plyne jen z fáze */
const loose = new Oars();

/** `phase` < 0 = vesla v klidu; `k` převádí metry na souřadnice postavy (1 / měřítko) */
export function rowPose(d: AvatarDims, phase: number, oars: Oars | null, k: number, t: number, out: PoseOut): [HandGrip, HandGrip] {
  const active = phase >= 0;
  if (!oars) { oars = loose; oars.update(Infinity, { phase: Math.max(0, phase), count: 0, side: 0, active }); }
  ridePose(d, 'sit', { crank: null, crankR: 0, grip: null, recline: 0.04 }, 0, t, out);
  const r = out.rot, power = strokePower(phase, active), sweep = (oars.state[0].sweep + oars.state[1].sweep) / 2;
  const pelvis = -0.04 - 0.36 * sweep - 0.1 * power, spine = 0.12 + 0.05 * power, chest = 0.03, lean = pelvis + spine + chest;
  r[BONE.PELVIS * 3] = pelvis; r[BONE.SPINE * 3] = spine; r[BONE.CHEST * 3] = chest; r[BONE.HEAD * 3] = -lean * 0.8;
  for (const side of [0, 1]) legTo(d, side, 0.06 * d.height, 0, -0.09 * k, 0.7 * k, 0, pelvis, out); // chodidla na opěrce
  const sh = shoulderPos(d, out.pelvisY, out.pelvisZ, pelvis, spine, chest), c = Math.cos(lean), s = Math.sin(lean);
  return oars.grips().map(({ at, shaft }, side): HandGrip => {
    const q = side ? -1 : 1, hold: V3 = [at[0] * k, at[1] * k, at[2] * k];
    armToHold(d, side, [q * d.shoulderX, sh[0], sh[1]], hold, (v) => [v[0], v[1] * c + v[2] * s, v[2] * c - v[1] * s], out);
    // nadhmat: prsty jdou přes žerď dopředu a zavřou se kolem ní, dlaň leží shora
    const along = shaft[2], fingers = unit([-along * shaft[0], -along * shaft[1], 1 - along * along]), down = cross(shaft, fingers), flip = down[1] > 0 ? -1 : 1;
    return { at: hold, fingers, palm: [down[0] * flip, down[1] * flip, down[2] * flip], curl: 0.95, elbow: [q * 0.55, -0.7, -0.6] };
  }) as [HandGrip, HandGrip];
}
