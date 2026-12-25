// Posádka vozidla v podobě Ultra: řidič drží volant na jeho skutečném místě, nohy má na pedálech a dívá se do zrcátek,
// spolujezdci mají ruce na stehnech nebo v klíně a koukají z okna. Jednodušší postavy se to netýká. Ruce se počítají až
// po pohybu trupu (ultraMotion.ts), jinak by se od volantu odlepily.
import * as THREE from 'three';
import { smoothstep } from '../../core/util';
import { BONE, twoBoneIK, type AvatarDims, type PoseOut } from '../../player/avatarPose';
import type { CarSpec } from '../../vehicles/carSpecs';
import { PART } from '../rig';
import type { UltraGear } from './ultraGearLook';
import { aimHand, curlHand, reachArm, curlRim, rimHand } from './ultraReach';

export interface CrewSeat {
  driver: boolean;
  /** posun podrobné postavy vůči jednoduché v soustavě vozu (m): x doleva, y nahoru, z dopředu */
  shift: readonly [number, number, number];
  /** horní plocha sedáku, podlaha a volant vůči zemi pod vozem a středu sedadla (m) */
  seat: number; floor: number;
  wheel: readonly [number, number, number];
  /** místo pro nohy před sedadlem (m) */
  legroom: number;
  /** bok, na kterém je okno: +1 vlevo, −1 vpravo */
  window: number;
  gear?: UltraGear;
}

/** nízké vozy mají v podrobném modelu sedák níž než ve zjednodušeném (vehicles/ultra/carShell.ts) */
const LOW_SEAT = 0.2;

/** místo v kabině podle rozměrů vozu; `y` = výška počátku jednoduché postavy nad zemí (m) */
export function crewSeat(spec: CarSpec, seat: { role: string; x: number; z: number }, y: number, gear?: UltraGear): CrewSeat {
  const c = spec.cockpit, low = spec.shape.roof < 1.85, front = Math.abs(seat.z - c.seatZ) < 0.01, x = low && front ? seat.x * 1.12 : seat.x;
  return {
    driver: seat.role === 'driver', shift: [x - seat.x, -y, 0], seat: spec.seatY - (low ? LOW_SEAT : 0) + 0.08,
    floor: spec.shape.sill + 0.07, wheel: [c.wheel[0] - x, c.wheel[1], c.wheel[2] - seat.z], legroom: front ? 0.78 : 0.5, window: Math.sign(x) || 1, gear,
  };
}

type CrewUniform = { top: number; bottom: number; gear: UltraGear };
/** tmavě modrý oděv pořádkové policie, stejný v osobním voze i v zásahové dodávce */
const POLICE: CrewUniform = { top: 0x172b48, bottom: 0x172b48, gear: { duty: 'police', rank: 1, uniform: true } };
const UNIFORMS: Partial<Record<CarSpec['body'], CrewUniform>> = {
  police: POLICE,
  ambulance: { top: 0xd7df37, bottom: 0x273b4b, gear: { duty: 'ambulance', rank: 1, uniform: true, hivis: 'full' } },
  fire: { top: 0x1b2230, bottom: 0x1b2230, gear: { uniform: true, hivis: 'full' } },
  responseVan: POLICE,
  wasteTruck: { top: 0xd8641c, bottom: 0x2c333a, gear: { uniform: true, hivis: 'full' } },
};
/** služební oděv posádky: upraví paletu a vrátí výstroj; civilní vozy nic */
export function crewUniform(body: CarSpec['body'], palette: number[]): UltraGear | undefined {
  const u = UNIFORMS[body];
  if (!u) return undefined;
  palette[PART.TOP] = palette[PART.SLEEVE] = u.top;
  palette[PART.BOTTOM] = palette[PART.SHIN] = u.bottom;
  palette[PART.SHOES] = 0x17191d;
  return u.gear;
}

/** natočení volantu (rad, kladné doleva) z rychlosti otáčení vozu a jeho rychlosti */
export function wheelTurn(yawRate: number, speed: number): number {
  return speed < 0.6 ? 0 : THREE.MathUtils.clamp(yawRate * 2.7 / Math.max(speed, 2) * 13, -1.1, 1.1);
}
/** pohled: krátké otočení hlavy (rad) ve vteřině `t`; řidič do zrcátek, spolujezdec z okna a zase dopředu */
export function crewGlance(t: number, seat: Pick<CrewSeat, 'driver' | 'window'>, moving: boolean): number {
  const T = seat.driver ? (moving ? 9 : 6) : 11, n = Math.floor(t / T), u = t - n * T, side = (Math.imul(n + 3, 0x9e3779b1) >>> 30) & 1 ? 1 : -1;
  if (seat.driver) return side * (side === seat.window ? 0.62 : 0.4) * smoothstep(1, 1.35, u) * (1 - smoothstep(1.9, 2.3, u));
  return seat.window * 0.75 * smoothstep(2, 2.9, u) * (1 - smoothstep(6.5, 7.4, u)) - seat.window * 0.45 * smoothstep(8.5, 9, u) * (1 - smoothstep(10, 10.6, u));
}

const RIM = 0.187, TAU = Math.PI * 2;
const W = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3(), lap = new THREE.Vector3(), hub = new THREE.Vector3();
const qHand = new THREE.Quaternion(), qLap = new THREE.Quaternion();

export class CrewWork {
  private yaw = NaN;
  private steer = 0;
  private stopped = 0;
  private lean = 0;
  /** poloha kolen v rovině yz (levé, pravé) pro ruce na stehnech */
  private readonly knee: [number, number][] = [[0, 0], [0, 0]];
  private hip: [number, number] = [0, 0];
  /** zvyk: ruce v klíně, jinak na stehnech; uvolněný řidič na místě pustí volant pravou rukou */
  private readonly folded: boolean;
  private readonly relaxed: boolean;

  constructor(readonly seat: CrewSeat, private t: number) {
    const h = Math.imul(Math.round(t * 1000) + 17, 0x9e3779b1) >>> 0;
    this.folded = h % 5 < 2; this.relaxed = h % 7 < 3;
  }

  /** výška počátku postavy nad zemí pod vozem (m) */
  base(d: AvatarDims, k: number): number { return this.seat.seat - (d.kneeY - 0.052 * d.height) * k; }

  /** před pohybem trupu: opření, nohy na podlaze a pohled; `heading` = natočení vozu, `speed` m/s */
  sit(d: AvatarDims, k: number, dt: number, heading: number, speed: number, out: PoseOut): void {
    this.t += dt;
    if (dt > 0) {
      const turn = Number.isNaN(this.yaw) ? 0 : heading - this.yaw, wrapped = turn - TAU * Math.round(turn / TAU), rate = Math.abs(wrapped) > 0.6 ? 0 : wrapped / dt;
      this.yaw = heading;
      this.steer += (wheelTurn(rate, speed) - this.steer) * (1 - Math.exp(-6 * dt));
      this.lean += (THREE.MathUtils.clamp(rate * speed * 0.012, -0.09, 0.09) - this.lean) * (1 - Math.exp(-4 * dt));
      this.stopped = Math.min(1, Math.max(0, this.stopped + (speed < 0.3 ? dt : -dt * 3) / 1.6));
    }
    const r = out.rot, s = this.seat, moving = speed > 0.6, look = crewGlance(this.t, s, moving);
    const back = s.driver ? -0.16 : -0.24;
    out.pelvisY = d.kneeY - d.hipY; out.pelvisZ = 0;
    r[BONE.PELVIS * 3] = back; r[BONE.PELVIS * 3 + 1] = r[BONE.PELVIS * 3 + 2] = 0;
    r[BONE.SPINE * 3] = 0.03; r[BONE.CHEST * 3] = 0.05; r[BONE.SPINE * 3 + 2] = this.lean * 0.6; r[BONE.CHEST * 3 + 2] = this.lean * 0.4;
    r[BONE.CHEST * 3 + 1] = look * 0.14;
    r[BONE.HEAD * 3] = -back - 0.08 + 0.02 * Math.sin(this.t * 0.6); r[BONE.HEAD * 3 + 1] = look * 0.86; r[BONE.HEAD * 3 + 2] = -this.lean * 0.7;
    // nohy: řidič na pedálech, ostatní volně na podlaze
    const hipY = d.kneeY, floor = (s.floor - this.base(d, k)) / k;
    this.hip = [hipY, 0];
    for (let i = 0; i < 2; i++) {
      const pedal = s.driver ? (i ? 0.03 : -0.02) : i ? -0.05 : 0.02, foot = s.driver ? -0.5 : -0.16;
      const reach = (d.hipY - d.ankleY) * 0.97, y = floor + d.ankleY + (s.driver ? 0.05 : 0.02), z = Math.min((s.legroom + pedal) / k, Math.sqrt(Math.max(0.05, reach * reach - (hipY - y) ** 2)));
      const [thigh, knee] = twoBoneIK(hipY, 0, y, z, d.hipY - d.kneeY, d.kneeY - d.ankleY, true);
      const T = (i ? BONE.R_THIGH : BONE.L_THIGH) * 3;
      r[T] = thigh - back; r[T + 1] = (i ? -1 : 1) * (s.driver ? 0.1 : 0.14); r[T + 2] = 0;
      r[T + 3] = knee; r[T + 4] = r[T + 5] = 0;
      r[T + 6] = foot - thigh - knee; r[T + 7] = r[T + 8] = 0;
      const l = d.hipY - d.kneeY;
      this.knee[i] = [hipY - Math.cos(thigh) * l, -Math.sin(thigh) * l];
    }
  }

  /** po pohybu trupu: ruce; počátek postavy leží `base` nad zemí */
  reach(bones: readonly THREE.Bone[], d: AvatarDims, k: number): void {
    const s = this.seat, wy = (s.wheel[1] - this.base(d, k)) / k;
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, down = !s.driver ? 1 : i && this.relaxed ? smoothstep(0, 1, this.stopped) : 0;
      // ruka na stehně, nebo složená v klíně
      const fold = !s.driver && this.folded, at = fold ? 0.42 : 0.6;
      lap.set(side * (fold ? 0.075 : d.hipX + 0.045), this.hip[0] + (this.knee[i][0] - this.hip[0]) * at + 0.052 * d.height + (fold && i ? 0.03 : 0), this.knee[i][1] * at - 0.05);
      f.set(-side * (fold ? 0.9 : 0.25), (this.knee[i][0] - this.hip[0]) * 1.1 - 0.12, fold ? 0.55 : 1).normalize();
      aimHand(qLap, bones, i, f, n.set(0, -1, 0.1));
      if (down < 1) {
        // věnec volantu: ruka na „tři čtvrtě na tři“, při zatáčení jde s ním
        rimHand(W, qHand, bones, i, hub.set(s.wheel[0] / k, wy, s.wheel[2] / k), RIM / k, 0, this.steer * 0.75 - side * 0.3);
        qHand.slerp(qLap, down); W.lerp(lap, down);
        W.y += 0.06 * Math.sin(Math.PI * down);
      } else { qHand.copy(qLap); W.copy(lap); }
      reachArm(bones, i, W, qHand);
      curlHand(bones, i, 0.22);
      if (down < 1) curlRim(bones, i, 1 - down);
    }
  }
}
