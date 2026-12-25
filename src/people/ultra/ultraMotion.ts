// Pohyb postavy Ultra: dolaďuje hotovou pózu hry (avatarPose.ts) na kostech, nic z ní nenahrazuje. Přidává přenášení
// váhy, dosednutí na patu a odraz ze špičky, náklon v zatáčce, přešlapování při otáčení na místě, chodidla na schodech
// a svahu, dech po běhu, prsty, mrkání a pohled očí. Hra pózu každý snímek nastaví znovu, úpravy se proto nesčítají.
import * as THREE from 'three';
import { lerp, smoothstep } from '../../core/util';
import { BONE, gaitParams, heelLift, type AvatarDims, type AvatarState, type WheelRim } from '../../player/avatarPose';
import { FINGER_ENDS, ultraBone, type UltraBoneName } from './ultraRig';

const TAU = Math.PI * 2;
/** výška povrchu v místě (x, z) poblíž výšky y; bez ní postava počítá s rovinou */
export type GroundProbe = (x: number, z: number, y: number) => number;

export interface MotionInput {
  dt: number;
  /** m/s ve skutečném měřítku */
  speed: number;
  state: AvatarState | 'boxing';
  /** fáze dvojkroku 0–1 (levá dosedá v 0) */
  phase: number;
  root: THREE.Object3D;
  ground?: GroundProbe | null;
  /** nohy a trup smí upravit (ne při navazující póze vstávání nebo zkoušky) */
  body: boolean;
  /** ruce nic nenesou */
  arms: boolean;
  /** jak moc paže volně visí (0–1), když náklad teprve bere nebo odkládá; výchozí podle `arms` */
  free?: number;
  /** ve stoji drží chodidla na místě (ne když postavu něco veze); výchozí ano */
  plant?: boolean;
  /** sevření prstů místo výchozího podle stavu */
  grip?: number;
  /** pravá ruka něco drží */
  hold?: boolean;
  /** pozor: dívá se před sebe a nekývá hlavou */
  attention?: boolean;
  /** pohled na určené místo: natočení vlevo a sklon dolů vůči tělu (rad) */
  look?: readonly [number, number] | null;
  /** postava sedí nebo stojí ve voze: síla jeho světla uvnitř (0–1) */
  cabin?: number;
  /** řídí: nohy drží u pedálů i v sukni */
  pedals?: boolean;
  /** jede uvnitř vozu MHD */
  aboard?: boolean;
  /** ruce na věnci volantu se středem `at` */
  rim?: WheelRim & { at: THREE.Vector3; weight: number };
  /** leží naznak: výška podložky nad počátkem postavy (m, v jejím měřítku) a váha 0–1; hlava na ni dolehne */
  pillow?: { y: number; weight: number };
  /** mluví: pohybuje ústy (0–1) */
  talk?: number;
  /** s kým je v hovoru: usměje se; `false` = služební neutrální výraz */
  friendly?: boolean;
}
/** výraz: mrknutí, úsměv, otevřená ústa, obočí */
export interface FaceSink { setFace(blink: number, smile: number, open: number, brow: number): void }

interface FootLock { on: boolean; x: number; z: number; yaw: number; fx: number; fz: number; fyaw: number; t: number; high: number }

/** jak pevně drží prsty: volná ruka, sevřená pěst nebo úchop */
const GRIP: Partial<Record<MotionInput['state'], number>> = {
  bike: 1, bmx: 1, scooter: 1, kayak: 1, pullup: 1, dip: 1, bench: 1, climb: 0.75, paddleboard: 1, paddleboardKneel: 1, rowboat: 1, canopy: 1,
  punch: 1.15, guard: 1.15, boxing: 1.15, freefall: 0.05, swim: 0, policeStop: 0, policeGo: 0, policeCaution: 0, basketball: 0.15, air: 0.2, bungee: 0.1, sled: 0.9, skate: 0.45,
};
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const v = new THREE.Vector3(), v2 = new THREE.Vector3(), hip = new THREE.Vector3(), want = new THREE.Vector3();
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), qPelvis = new THREE.Quaternion();
const ankle = [new THREE.Vector3(), new THREE.Vector3()], sole = [new THREE.Quaternion(), new THREE.Quaternion()];
const THIGH = [BONE.L_THIGH, BONE.R_THIGH], UPPER = [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM], FORE = [BONE.L_FOREARM, BONE.R_FOREARM];
const pair = (n: string) => [ultraBone(`L_${n}` as UltraBoneName), ultraBone(`R_${n}` as UltraBoneName)];
const EYE = pair('EYE'), HAND = pair('HAND'), FINGERS = pair('FINGERS'), TIPS = pair('FINGERTIPS'), THUMB = pair('THUMB'), TOES = pair('TOES');

export class UltraMotion {
  private readonly feet: FootLock[] = [0, 1].map(() => ({ on: false, x: 0, z: 0, yaw: 0, fx: 0, fz: 0, fyaw: 0, t: 1, high: NaN }));
  private time = 0;
  private yaw = NaN;
  private yawRate = 0;
  private lastSpeed = 0;
  private push = 0;
  private bodyY = NaN;
  private weightSide = 1;
  private weight = 0;
  private weightLeft = 2;
  private effort = 0;
  private breath = 0;
  private grip = 0;
  private unsettled = 0;
  /** víčka v klidu přivřená (osobní rys) a povaha výrazu 0–1 */
  lids = 0;
  private readonly mood: number;
  private warm = 0;
  private gazeYaw = 0;
  private gazePitch = 0;
  /** krátké uhnutí očí při pohledu na druhého */
  private aside = 0;
  private headYaw = 0;
  private headPitch = 0;
  private gazeLeft = 0.8;
  private blinkIn = 1.4;
  private blinkT = 1;
  private seed: number;

  /** silná stavba 0–1: visící paže drží dál od boků, jinak by se prsty nořily do sukně a kalhot */
  girth = 0;

  constructor(private readonly bones: readonly THREE.Bone[], private readonly dims: AvatarDims, seed: number) { this.seed = (seed >>> 0) || 1; this.mood = ((Math.imul(this.seed, 0x9e3779b1) >>> 12) & 1023) / 1023; }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2 ** 32;
  }

  update(m: MotionInput, face: FaceSink): void {
    const dt = Math.min(Math.max(m.dt, 0), 0.1), k = m.root.scale.x || 1, sp = Math.max(0, m.speed) / k;
    this.time += dt;
    const yaw = m.root.rotation.y;
    if (dt > 0) {
      const turn = Number.isNaN(this.yaw) ? 0 : wrap(yaw - this.yaw);
      // skok natočení (přemístění, záběr) není otáčení
      this.yawRate += ((Math.abs(turn) > 1.2 ? 0 : THREE.MathUtils.clamp(turn / dt, -8, 8)) - this.yawRate) * ease(12, dt);
      this.push += (THREE.MathUtils.clamp((sp - this.lastSpeed) / dt, -8, 8) - this.push) * ease(7, dt);
      this.lastSpeed = sp;
      this.yaw = yaw;
    }
    const run = smoothstep(2.8, 4.6, sp), move = smoothstep(0.05, 0.6, sp);
    this.effort += ((m.state === 'ground' ? run : 0) - this.effort) * ease(this.effort < run ? 0.25 : 0.12, dt);
    this.breath += dt * (1.6 + 2.6 * this.effort);
    const onFoot = m.state === 'ground' && m.body;
    if (onFoot) this.walk(m, k, sp, move, run, dt);
    else { this.bodyY = NaN; for (const f of this.feet) { f.on = false; f.high = NaN; } }
    this.torso(m, onFoot);
    this.hands(m, move, run, dt);
    this.look(m, onFoot, move, dt, face);
  }

  // -------------------------------------------------------------------------------------------------------------
  // nohy a pánev

  private readLeg(side: number): void {
    const b = this.bones, T = b[THIGH[side]], S = b[THIGH[side] + 1], F = b[THIGH[side] + 2], P = b[BONE.PELVIS];
    q.copy(P.quaternion);
    ankle[side].copy(T.position).applyQuaternion(q).add(P.position);
    q.multiply(T.quaternion);
    ankle[side].add(v.copy(S.position).applyQuaternion(q));
    q.multiply(S.quaternion);
    ankle[side].add(v.copy(F.position).applyQuaternion(q));
    sole[side].copy(q).multiply(F.quaternion);
  }

  /** noha na kotník `ankle[side]` a natočení chodidla `sole[side]`; koleno míří zhruba tam, kam špička */
  private solveLeg(side: number, twist: number): void {
    const b = this.bones, T = b[THIGH[side]], S = b[THIGH[side] + 1], F = b[THIGH[side] + 2], P = b[BONE.PELVIS];
    qPelvis.copy(P.quaternion);
    hip.copy(T.position).applyQuaternion(qPelvis).add(P.position);
    want.copy(ankle[side]).sub(hip);
    const l1 = S.position.length(), l2 = F.position.length();
    const d = THREE.MathUtils.clamp(want.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.9985);
    want.normalize();
    S.rotation.set(Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1)), 0, 0);
    q.copy(qPelvis).multiply(T.quaternion);
    v.copy(F.position).applyQuaternion(S.quaternion).add(S.position).applyQuaternion(q).normalize();
    q.premultiply(q2.setFromUnitVectors(v, want));
    // osa nohy míří dolů, kladné vytočení chodidla kolem svislé osy je proto opačné
    q.premultiply(q2.setFromAxisAngle(want, -twist));
    T.quaternion.copy(q2.copy(qPelvis).invert()).multiply(q);
    q.multiply(S.quaternion);
    F.quaternion.copy(q.invert()).multiply(sole[side]);
  }

  private walk(m: MotionInput, k: number, sp: number, move: number, run: number, dt: number): void {
    const d = this.dims, b = this.bones, h = d.height, root = m.root, P = b[BONE.PELVIS], gait = gaitParams(sp, h);
    this.readLeg(0); this.readLeg(1);

    // přenášení váhy: ve stoji pomalu z nohy na nohu, v kroku nad opornou nohu
    this.weightLeft -= dt;
    if (this.weightLeft <= 0) { this.weightSide = -this.weightSide; this.weightLeft = 5 + 7 * this.random(); }
    this.weight += (this.weightSide - this.weight) * ease(1.6, dt);
    const beat = Math.sin(TAU * m.phase), still = this.weight * (1 - move), stride = beat * move;
    P.position.x += h * (0.017 * still + 0.013 * stride * (1 - 0.6 * run));
    const roll = 0.045 * still + 0.05 * stride * (1 - 0.4 * run);
    // náklon do zatáčky (kladné natáčení = doleva) a do rozběhu
    const lean = THREE.MathUtils.clamp(this.yawRate * sp * 0.018, -0.16, 0.16), drive = THREE.MathUtils.clamp(this.push * 0.018, -0.1, 0.12);
    P.rotation.z += roll - lean * 0.6;
    P.rotation.y += 0.05 * beat * move;
    P.rotation.x += drive * 0.4;
    b[BONE.SPINE].rotation.z -= roll * 0.65 + lean * 0.2;
    b[BONE.SPINE].rotation.x += drive * 0.6;
    b[BONE.CHEST].rotation.z -= roll * 0.55 - lean * 0.1;
    b[BONE.CHEST].rotation.y += 0.05 * still - 0.09 * beat * move;
    b[BONE.HEAD].rotation.z += roll * 0.2 + lean * 0.4;
    b[BONE.HEAD].rotation.x -= drive * 0.7;

    const cos = Math.cos(root.rotation.y), sin = Math.sin(root.rotation.y), hold = m.plant === false ? 0 : 1 - smoothstep(0.05, 0.5, sp);
    const twist = [0, 0], swing = [0, 0];
    for (let i = 0; i < 2; i++) {
      const sign = i ? -1 : 1, a = ankle[i], u = (m.phase + i * 0.5) % 1;
      // stopy chůze leží blíž k ose těla
      a.x *= 1 - 0.32 * move - 0.1 * run * move;
      swing[i] = u > gait.stance ? Math.sin(Math.PI * (u - gait.stance) / (1 - gait.stance)) * move : 0;
      let out = sign * 0.07 * move;
      // běh: krátké dosednutí na patu (chůze ho má už v kroku, `GaitParams.natural`)
      const heel = 0.064 * run * move * (u > 0.5 ? smoothstep(0.78, 0.98, u) : 1 - smoothstep(0, 0.09, u));
      if (heel > 0) {
        q.setFromAxisAngle(X, -heel);
        v.set(0, -d.ankleY, d.heelZ * 0.7);
        a.add(v).sub(v2.copy(v).applyQuaternion(q));
        sole[i].premultiply(q);
      }
      if (hold > 0) out += this.plant(i, m, k, cos, sin, hold, dt);
      else this.feet[i].on = false;
      twist[i] = out;
    }
    if (hold > 0) this.chooseStep(m, k, cos, sin, dt);
    this.followGround(m, k, cos, sin, swing, move, dt);

    for (let i = 0; i < 2; i++) {
      if (twist[i]) sole[i].premultiply(q.setFromAxisAngle(Y, twist[i]));
      this.solveLeg(i, twist[i] * 0.55);
      // prsty nohy zůstávají na zemi, když se pata zvedá k odrazu
      const u = (m.phase + i * 0.5) % 1, down = Math.asin(THREE.MathUtils.clamp(-v.set(0, 0, 1).applyQuaternion(sole[i]).y, -1, 1));
      const free = u > gait.stance ? smoothstep(0, 0.3, (u - gait.stance) / (1 - gait.stance)) : 0;
      b[TOES[i]].rotation.x = -THREE.MathUtils.clamp(down, 0, 0.85) * (1 - free * move);
    }
  }

  /** místo a natočení chodidla v souřadnicích rodiče postavy */
  private plant(i: number, m: MotionInput, k: number, cos: number, sin: number, hold: number, dt: number): number {
    const f = this.feet[i], a = ankle[i], p = m.root.position, sign = i ? -1 : 1, open = sign * 0.05;
    const wx = p.x + k * (a.x * cos + a.z * sin), wz = p.z + k * (a.z * cos - a.x * sin), yaw = m.root.rotation.y + open;
    const far = Math.hypot(wx - f.x, wz - f.z) > 0.55 * k || Math.abs(wrap(yaw - f.yaw)) > 1.25;
    if (!f.on || far) { f.on = true; f.x = wx; f.z = wz; f.yaw = yaw; f.t = 1; }
    let lift = 0;
    if (f.t < 1) {
      f.t = Math.min(1, f.t + dt / (0.3 / (1 + Math.abs(this.yawRate) * 0.3)));
      const e = smoothstep(0, 1, f.t), size = Math.min(1, Math.hypot(wx - f.fx, wz - f.fz) * 5 + Math.abs(wrap(yaw - f.fyaw)) * 1.5);
      f.x = lerp(f.fx, wx, e); f.z = lerp(f.fz, wz, e); f.yaw = f.fyaw + wrap(yaw - f.fyaw) * e;
      lift = Math.sin(Math.PI * f.t) * 0.035 * this.dims.height * size;
    }
    const dx = (f.x - p.x) / k, dz = (f.z - p.z) / k;
    a.x = lerp(a.x, dx * cos - dz * sin, hold);
    a.z = lerp(a.z, dx * sin + dz * cos, hold);
    a.y += lift * hold;
    return wrap(f.yaw - m.root.rotation.y) * hold;
  }

  /** přešlápne vždy jen jedna noha, ta dál od místa, kde má stát */
  private chooseStep(m: MotionInput, k: number, cos: number, sin: number, dt: number): void {
    const [l, r] = this.feet, d = this.dims, p = m.root.position;
    if (!l.on || !r.on || l.t < 1 || r.t < 1) return;
    let worst = 0, pick = -1;
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], sign = i ? -1 : 1, x = sign * d.hipX, z = 0.012 * d.height * sign;
      const e = Math.hypot(p.x + k * (x * cos + z * sin) - f.x, p.z + k * (z * cos - x * sin) - f.z) / k * 4 + Math.abs(wrap(m.root.rotation.y + sign * 0.05 - f.yaw));
      if (e > worst) { worst = e; pick = i; }
    }
    this.unsettled = worst > 0.2 ? this.unsettled + dt : 0;
    if (worst < 0.42 && this.unsettled < 0.35) return;
    const f = this.feet[pick];
    f.t = 0; f.fx = f.x; f.fz = f.z; f.fyaw = f.yaw;
  }

  /** chodidla na skutečný povrch, pánev podle nižší nohy; na schodech tělo stoupá plynule */
  private followGround(m: MotionInput, k: number, cos: number, sin: number, swing: number[], move: number, dt: number): void {
    const { ground, root } = m, d = this.dims, P = this.bones[BONE.PELVIS], base = root.position.y / k;
    if (!ground) { this.bodyY = NaN; return; }
    const at = (x: number, z: number) => {
      const y = ground(root.position.x + k * (x * cos + z * sin), root.position.z + k * (z * cos - x * sin), root.position.y + 0.12) / k - base;
      return Math.abs(y) < 0.45 ? y : 0;
    };
    let drop = 0;
    const rise = [0, 0];
    for (let i = 0; i < 2; i++) {
      const a = ankle[i], f = this.feet[i], ball = at(a.x, a.z + d.ballZ), heel = at(a.x, a.z + d.heelZ);
      const edge = Math.abs(ball - heel) > 0.07;
      let y = edge ? Math.max(ball, heel) : lerp(heel, ball, -d.heelZ / (d.ballZ - d.heelZ));
      // ve švihu se noha zvedá včas nad další stupeň
      if (swing[i] > 0.05) y = Math.max(y, at(a.x, a.z + d.toeZ + 0.14));
      const high = base + y;
      f.high = Number.isNaN(f.high) || Math.abs(high - f.high) > 0.6 ? high : f.high + (high - f.high) * ease(swing[i] > 0.05 ? 16 : 32, dt);
      rise[i] = f.high - base;
      if (!edge) {
        const pitch = THREE.MathUtils.clamp(Math.atan2(ball - heel, d.ballZ - d.heelZ), -0.45, 0.45) * (1 - 0.7 * swing[i]);
        sole[i].premultiply(q.setFromAxisAngle(X, -pitch));
      }
      drop = Math.min(drop, rise[i] * (1 - 0.8 * swing[i]));
    }
    const target = base + Math.max(drop * 0.8, -0.3);
    this.bodyY = Number.isNaN(this.bodyY) || Math.abs(target - this.bodyY) > 0.5 ? target : this.bodyY + (target - this.bodyY) * ease(11, dt);
    this.bodyY = Math.min(this.bodyY, target + 0.035);
    P.position.y += this.bodyY - base;
    for (let i = 0; i < 2; i++) {
      const a = ankle[i];
      a.y += rise[i];
      // níž položená noha na schodech: když nedosáhne, zvedne se na špičku. Na rovině a v mírném svahu ne: dlouhý krok
      // tam natahuje nohu na patu skoro celou a špička by se při došlapu sklopila pod ni.
      const reach = (d.hipY - d.ankleY) * 0.99, step = smoothstep(0.07, 0.13, -rise[i]);
      if (swing[i] > 0.05 || step === 0 || Math.hypot(P.position.y - a.y, a.z - P.position.z) <= reach) continue;
      const up = Math.min(heelLift(d, P.position.y - rise[i], P.position.z, a.z + d.ballZ, reach), 0.9) * step;
      if (up <= 0) continue;
      const c = Math.cos(up), s = Math.sin(up), z = a.z + d.ballZ;
      if (rise[i] + d.ankleY * c + d.ballZ * s <= a.y) continue;
      a.y = rise[i] + d.ankleY * c + d.ballZ * s;
      a.z = z + d.ankleY * s - d.ballZ * c;
      sole[i].premultiply(q.setFromAxisAngle(X, up * Math.max(0.4, move)));
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // trup, ruce, obličej

  private torso(m: MotionInput, onFoot: boolean): void {
    if (!m.body) return;
    const b = this.bones, deep = onFoot ? 0.012 + 0.03 * this.effort : 0.008, s = Math.sin(this.breath);
    b[BONE.CHEST].rotation.x -= deep * s;
    b[BONE.HEAD].rotation.x += deep * 0.8 * s;
    if (!onFoot || !m.arms) return;
    for (let i = 0; i < 2; i++) b[UPPER[i]].rotation.z += (i ? -1 : 1) * (0.012 + 0.02 * this.effort) * s * (m.free ?? 1);
  }

  private hands(m: MotionInput, move: number, run: number, dt: number): void {
    const free = m.free ?? 1, b = this.bones, ground = m.state === 'ground';
    const goal = m.grip ?? (m.arms ? GRIP[m.state] ?? lerp(0.2 + 0.12 * move, 0.6, run) : 0.7);
    this.grip += (goal - this.grip) * (dt > 0 ? ease(9, dt) : 1);
    for (let i = 0; i < 2; i++) {
      const sign = i ? -1 : 1, u = (m.phase + i * 0.5) % 1, back = Math.cos(TAU * u), late = Math.cos(TAU * u - 0.7);
      const held = m.hold && i === 1 ? 1 : this.grip;
      const slow = 0.05 * Math.sin(this.time * 0.7 + i * 2.1) * (1 - run);
      if (ground && m.arms) {
        // paže jde vpředu lehce před tělo, předloktí a zápěstí se zpožďují
        b[UPPER[i]].rotation.z += sign * (0.085 * this.girth - 0.05 * Math.max(0, -back) * move) * free;
        b[UPPER[i]].rotation.x -= 0.03 * (1 - move) * free;
        // dlaň visící ruky míří ke stehnu a trochu dozadu; vpředu se s ohnutým loktem dál přetáčí dolů, aby nesměřovala vzhůru
        b[FORE[i]].rotation.y -= sign * (0.55 + 0.95 * Math.max(0, -back) * move) * (1 - 0.5 * run) * free;
        b[FORE[i]].rotation.x -= ((0.08 * Math.max(0, -late) * move) * (1 - run) + 0.05 * (1 - move)) * free;
      }
      b[HAND[i]].rotation.set(ground ? 0.1 * late * move * (1 - 0.5 * run) : 0, 0, -sign * (0.06 + 0.04 * slow));
      // dlaň míří ke stehnu a prsty jsou už v klidu volně pokrčené, sevření je proto otočí kolem podélné osy směrem k tělu
      b[FINGERS[i]].rotation.z = -sign * (held * 1.05 + slow);
      b[TIPS[i]].rotation.z = -sign * (held * 1.1 + slow); b[FINGER_ENDS[i]].rotation.z = 0;
      b[THUMB[i]].rotation.x = m.state === 'swim' && held < 0 ? 0.4 : held * 0.25; // plavec má palec u dlaně
      b[THUMB[i]].rotation.z = 0; // úchop volantu ohýbá palec i do strany
    }
  }

  private look(m: MotionInput, onFoot: boolean, move: number, dt: number, face: FaceSink): void {
    const b = this.bones;
    if (m.attention) this.gazeYaw = this.gazePitch = 0;
    this.gazeLeft -= dt;
    const aim = m.look;
    if (aim) {
      // dívá se na druhého, občas na chvilku uhne očima
      if (this.gazeLeft <= 0) { this.aside = this.aside || this.random() < 0.4 ? 0 : 0.22 * (this.random() < 0.5 ? -1 : 1); this.gazeLeft = this.aside ? 0.4 + 0.5 * this.random() : 1.5 + 3 * this.random(); }
      const wide = lerp(1.15, 0.6, move);
      this.gazeYaw = THREE.MathUtils.clamp(aim[0], -wide, wide) + this.aside; this.gazePitch = THREE.MathUtils.clamp(aim[1], -0.45, 0.6);
    } else if (this.aside) this.aside = 0;
    if (this.gazeLeft <= 0 && !m.attention) {
      // za chůze se člověk dívá hlavně před sebe, ve stoji víc kolem
      const wide = lerp(0.55, 0.22, move), before = this.gazeYaw, home = this.random() < 0.45;
      this.gazeYaw = home ? 0.06 * (this.random() - 0.5) : wide * (this.random() * 2 - 1);
      this.gazePitch = home ? 0 : 0.16 * (this.random() - 0.4);
      this.gazeLeft = home ? 1.2 + 2.5 * this.random() : 0.5 + 1.8 * this.random();
      if (Math.abs(this.gazeYaw - before) > 0.22 && this.random() < 0.6) this.blinkIn = 0;
    }
    // oči a hlava předbíhají tělo do zatáčky; oči skočí hned, hlava dojíždí
    const lead = aim ? 0 : THREE.MathUtils.clamp(this.yawRate * 0.16, -0.5, 0.5), wide = aim ? 1.3 : 0.8, yaw = THREE.MathUtils.clamp(this.gazeYaw + lead, -wide, wide);
    // sedící a ostatní bez cíle mají hlavu podle pózy; přechod je plynulý
    const free = onFoot || !!aim;
    this.headYaw += ((!free ? 0 : (yaw - (aim ? this.aside : 0)) * (aim ? 0.75 : 0.62)) - this.headYaw) * ease(4.5, dt);
    this.headPitch += ((free ? this.gazePitch * (aim ? 0.7 : 0.5) : 0) - this.headPitch) * ease(4, dt);
    b[BONE.HEAD].rotation.y += this.headYaw; b[BONE.HEAD].rotation.x += this.headPitch;
    const ex = free ? yaw - this.headYaw : this.gazeYaw * 0.5 - this.headYaw, ey = free ? this.gazePitch - this.headPitch : this.gazePitch * 0.5 - this.headPitch;
    const jitter = 0.006 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7);
    const eyeYaw = THREE.MathUtils.clamp(ex, -0.42, 0.42) + jitter, eyePitch = THREE.MathUtils.clamp(ey, -0.22, 0.28);
    for (const e of EYE) b[e].rotation.set(eyePitch, eyeYaw, 0, 'YXZ');

    this.blinkIn -= dt;
    if (this.blinkIn <= 0) { this.blinkT = 0; this.blinkIn = this.random() < 0.14 ? 0.3 : 2 + 4 * this.random(); }
    this.blinkT = Math.min(1, this.blinkT + dt / 0.19);
    const lid = this.blinkT < 0.35 ? this.blinkT / 0.35 : 1 - smoothstep(0.42, 1, this.blinkT);
    const slow = Math.sin(this.time * 0.31) * Math.sin(this.time * 0.17 + 1);
    // lidé se tváří klidně až mírně vesele, v hovoru se usmívají víc
    const smile = m.friendly === false ? 0.2 : 0.42 + 0.28 * this.mood + (m.friendly ? 0.22 : 0);
    this.warm += (smile - this.warm) * (dt > 0 ? ease(1.6, dt) : 1);
    face.setFace(Math.min(1, Math.max(lid, 0.05 + this.lids + 0.1 * Math.max(0, this.warm - 0.4) + Math.max(0, eyePitch) * 0.9)), this.warm + 0.06 * slow, this.effort * (0.22 + 0.1 * Math.sin(this.breath)) + (m.talk ?? 0) * 0.3 * Math.abs(Math.sin(this.time * 8.3) * Math.sin(this.time * 5.1 + 0.7)) * smoothstep(-0.6, -0.2, Math.sin(this.time * 1.3)),
      Math.max(0, 0.3 + 0.25 * this.warm + 0.12 * slow - Math.min(0, eyePitch) * 1.2));
  }
}
