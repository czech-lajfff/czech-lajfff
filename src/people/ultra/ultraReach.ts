// Ruka postavy Ultra na přesné místo: zápěstí na bod a natočení dlaně v soustavě postavy, paže se dopočítá z trupu.
// Volá se až po pohybu trupu (ultraMotion.ts), který herní pózu ještě posune.
import * as THREE from 'three';
import { BONE, type AvatarDims } from '../../player/avatarPose';
import { FINGER_ENDS, ultraBone } from './ultraRig';

const UPPER = [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM], FORE = [BONE.L_FOREARM, BONE.R_FOREARM];
const HAND = [ultraBone('L_HAND'), ultraBone('R_HAND')], FINGERS = [ultraBone('L_FINGERS'), ultraBone('R_FINGERS')], TIPS = [ultraBone('L_FINGERTIPS'), ultraBone('R_FINGERTIPS')], THUMB = [ultraBone('L_THUMB'), ultraBone('R_THUMB')];
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), I = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);
const turn = new THREE.Matrix4(), from = new THREE.Quaternion(), to = new THREE.Quaternion();
const basis = (q: THREE.Quaternion, along: THREE.Vector3, side: THREE.Vector3): THREE.Quaternion => {
  X.copy(along).normalize();
  Y.copy(side).addScaledVector(X, -side.dot(X)).normalize();
  return q.setFromRotationMatrix(turn.makeBasis(X, Y, Z.crossVectors(X, Y)));
};
/** otočení, které klidový směr `a` (s bokem `b`) převede na `c` (s bokem `d`) */
const align = (out: THREE.Quaternion, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => out.copy(basis(to, c, d)).multiply(basis(from, a, b).invert());
/** střed uchopeného předmětu od zápěstí: podél prstů a před dlaní (měřítko kostry) */
export const GRASP = { along: 0.082, off: 0.032 };
/** zápěstí ruky `i`, která drží předmět se středem v `at`; na tenké tyči (`rod`) podle délky dlaně, ať leží pod klouby prstů i menší ruce */
export function graspWrist(out: THREE.Vector3, bones: readonly THREE.Bone[], i: number, at: readonly [number, number, number], fingers: THREE.Vector3, palm: THREE.Vector3, rod = false): THREE.Vector3 {
  return out.set(...at).addScaledVector(fingers, (rod ? PALM - bones[FINGERS[i]].position.length() : 0) - GRASP.along).addScaledVector(palm, -GRASP.off);
}
const S = new THREE.Vector3(), W = new THREE.Vector3(), E = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3(), hinge = new THREE.Vector3(), upper = new THREE.Vector3(), lower = new THREE.Vector3(), rest = new THREE.Vector3(), side = new THREE.Vector3();
const qChest = new THREE.Quaternion(), qUpper = new THREE.Quaternion(), qFore = new THREE.Quaternion(), twist = new THREE.Quaternion(), q = new THREE.Quaternion();
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4();

/** natočení ruky `i` (0 levá, 1 pravá): prsty míří na `fingers`, dlaň na `palm` */
export function aimHand(out: THREE.Quaternion, bones: readonly THREE.Bone[], i: number, fingers: THREE.Vector3, palm: THREE.Vector3): THREE.Quaternion {
  return align(out, rest.copy(bones[FINGERS[i]].position), side.set(i ? 1 : -1, 0, 0), fingers, palm);
}

/** kam míří loket: dozadu, stranou od těla, dolů před bok, svěšený, číslem plynule od 0 (dozadu) po 1 (stranou a dopředu), nebo vlastním směrem */
export type Elbow = 'back' | 'out' | 'down' | 'hang' | number | readonly [number, number, number];
/** rameno S, loket E a zápěstí W ruky `i`, která sahá do bodu `wrist` */
function bend(bones: readonly THREE.Bone[], i: number, wrist: THREE.Vector3, elbow: Elbow): void {
  const U = bones[UPPER[i]], F = bones[FORE[i]], H = bones[HAND[i]];
  M.identity();
  for (const j of [BONE.PELVIS, BONE.SPINE, BONE.CHEST]) M.multiply(M2.compose(bones[j].position, bones[j].quaternion, ONE));
  qChest.setFromRotationMatrix(M);
  S.copy(U.position).applyMatrix4(M);
  const l1 = F.position.length(), l2 = H.position.length();
  dir.copy(wrist).sub(S);
  const d = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
  dir.normalize();
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // loket míří dolů, dozadu a trochu od těla
  if (typeof elbow === 'object') pole.set(...elbow); else if (elbow === 'out') pole.set(i ? -1 : 1, -0.55, 0.1); else if (elbow === 'hang') pole.set(i ? -0.3 : 0.3, -1, -0.3); else if (typeof elbow === 'number') pole.set((i ? -1 : 1) * (0.45 + 0.55 * elbow), -0.35, -1 + 1.35 * elbow); else {
    // čím výš ruka u `down` je, tím víc jde loket dolů a před tělo, aby neprošel trupem ani netrčel do výšky ramene; ruka v klíně má loket vzadu jako jindy
    const hang = elbow === 'down' ? THREE.MathUtils.smoothstep(dir.y, -0.6, 0) : 0;
    pole.set((i ? -1 : 1) * (0.45 + 0.15 * hang), -0.35 - 0.65 * hang, -1 + 1.5 * hang);
  }
  pole.addScaledVector(dir, -pole.dot(dir)).normalize();
  E.copy(S).addScaledVector(dir, a).addScaledVector(pole, h);
  W.copy(S).addScaledVector(dir, d);
}

/** jak je ruka `i` natažená, když sahá do bodu `wrist` (1 = celá délka paže) */
export function stretch(bones: readonly THREE.Bone[], i: number, wrist: THREE.Vector3): number {
  bend(bones, i, wrist, 'back');
  return S.distanceTo(wrist) / (bones[FORE[i]].position.length() + bones[HAND[i]].position.length());
}

const inPelvis = new THREE.Matrix4(), probe = new THREE.Vector3();
/** Nejmenší odklon lokte od polohy vzadu (0–1), při kterém je předloktí aspoň `gap` od trupu `trunk`; plynulý, takže loket při pohybu trupu neskáče. */
export function clearElbow(bones: readonly THREE.Bone[], i: number, wrist: THREE.Vector3, trunk: Trunk, gap: number): number {
  const root = bones[BONE.PELVIS], room = (t: number): number => {
    bend(bones, i, wrist, t);
    let near = Infinity;
    for (let k = 0; k <= 4; k++) near = Math.min(near, trunkGap(trunk, probe.copy(E).lerp(W, k / 4).applyMatrix4(inPelvis)));
    return near;
  };
  inPelvis.compose(root.position, root.quaternion, ONE).invert();
  // zápěstí na břiše nebo tašce je k trupu blíž než `gap` a loket s tím nic nezmůže: rozhodovala by zaokrouhlovací chyba a loket by skákal
  bend(bones, i, wrist, 0);
  gap = Math.min(gap, trunkGap(trunk, probe.copy(W).applyMatrix4(inPelvis)) - 0.001);
  let best = 0, most = room(0);
  if (most >= gap) return 0;
  for (let t = 0.2; t < 1.01; t += 0.2) {
    const r = room(t);
    if (r >= gap) {
      let lo = t - 0.2, hi = t;
      for (let n = 0; n < 6; n++) { const m = (lo + hi) / 2; if (room(m) >= gap) hi = m; else lo = m; }
      return hi;
    }
    if (r > most) { most = r; best = t; }
  }
  return best;
}

/** obrys trupu po výškách nad kyčlemi: polovina šířky, zadní a přední okraj (m kostry) */
export interface Trunk { step: number; rings: readonly (readonly [half: number, back: number, front: number])[] }
const trunks = new WeakMap<THREE.BufferGeometry, Trunk>();
/** trup změřený ze sítě oděvu nebo těla v klidové póze; rukávy se nepočítají */
export function trunkOf(g: THREE.BufferGeometry, d: AvatarDims): Trunk {
  const known = trunks.get(g);
  if (known) return known;
  const p = g.getAttribute('position'), step = 0.025 * d.height, count = Math.ceil((d.shoulderY - d.hipY) / step), rings = Array.from({ length: count }, (): [number, number, number] => [0, Infinity, -Infinity]);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), at = (p.getY(i) - d.hipY) / step;
    if (x > d.shoulderX * 0.95) continue;
    // bod patří do obou sousedních pásů, aby mezi řídkými řadami vrcholů nevznikla mezera
    for (const k of [Math.floor(at), Math.floor(at + 0.5)]) if (k >= 0 && k < count) { const ring = rings[k]; ring[0] = Math.max(ring[0], x); ring[1] = Math.min(ring[1], p.getZ(i)); ring[2] = Math.max(ring[2], p.getZ(i)); }
  }
  const trunk = { step, rings };
  trunks.set(g, trunk);
  return trunk;
}
/** vodorovná vzdálenost bodu (od kyčlí, osy pánve) od obrysu trupu; uvnitř záporná, nad a pod trupem Infinity */
export function trunkGap(t: Trunk, p: THREE.Vector3): number {
  const at = p.y / t.step, k = Math.floor(at);
  if (at < 0 || k >= t.rings.length) return Infinity;
  // mezi pásy se obrys mění plynule: skok na jejich hranici by přehazoval loket mezi dvěma řešeními
  const low = t.rings[k], next = t.rings[Math.min(t.rings.length - 1, k + 1)], a = low[0] ? low : next, b = next[0] ? next : low, f = at - k;
  if (!a[0]) return Infinity;
  const half = a[0] + (b[0] - a[0]) * f, back = a[1] + (b[1] - a[1]) * f, front = a[2] + (b[2] - a[2]) * f;
  const z = p.z - (back + front) / 2, r = Math.hypot(p.x / half, z / ((front - back) / 2));
  return r < 1e-6 ? -half : (1 - 1 / r) * Math.hypot(p.x, z);
}
/** přední okraj trupu nejvíc vpředu od kyčlí do výšky `up` */
export const trunkFront = (t: Trunk, up: number): number => { let z = 0; for (let k = 0; k * t.step < up && k < t.rings.length; k++) if (t.rings[k][0]) z = Math.max(z, t.rings[k][2]); return z; };

/** zápěstí ruky `i` do bodu `wrist` s natočením `hand`, s vahou `w`; mimo dosah se paže k bodu jen natáhne. `elbow`: loket dozadu, `out` stranou od těla (založené ruce), `down` dolů a před bok (ruka u úst), `hang` svěšený pod ramenem (tyč před tělem) */
export function reachArm(bones: readonly THREE.Bone[], i: number, wrist: THREE.Vector3, hand: THREE.Quaternion, w = 1, elbow: Elbow = 'back'): void {
  const U = bones[UPPER[i]], F = bones[FORE[i]], H = bones[HAND[i]];
  bend(bones, i, wrist, elbow);
  upper.copy(E).sub(S).normalize(); lower.copy(W).sub(E).normalize();
  hinge.crossVectors(upper, lower).normalize();
  side.set(-1, 0, 0);
  align(qUpper, rest.copy(F.position), side, upper, hinge);
  align(qFore, rest.copy(H.position), side, lower, hinge);
  // většinu otočení zápěstí nese předloktí, jako ve skutečné ruce
  rest.normalize();
  q.copy(qFore).invert().multiply(hand);
  const p = q.x * rest.x + q.y * rest.y + q.z * rest.z, sign = q.w < 0 ? -1 : 1;
  twist.set(rest.x * p * sign, rest.y * p * sign, rest.z * p * sign, q.w * sign).normalize();
  qFore.multiply(q.copy(I).slerp(twist, 0.65));
  U.quaternion.slerp(qChest.invert().multiply(qUpper), w);
  F.quaternion.slerp(qUpper.invert().multiply(qFore), w);
  H.quaternion.slerp(qFore.invert().multiply(hand), w);
}

const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Z = new THREE.Vector3(0, 0, 1), along = new THREE.Vector3(), inward = new THREE.Vector3();
/** délka od zápěstí ke kloubům prstů, pro kterou je úchop věnce naměřený; menší ruka drží o to blíž */
const PALM = 0.11;
/**
 * Zápěstí a natočení ruky `i`, která zvenku drží věnec volantu: dlaň na jeho boku, prsty za ním a palec přes něj vpředu.
 * `angle` = natočení kolem osy volantu proti poloze 9 a 3 hodin (kladné doleva), `tilt` = sklon od svislice, `lift` = ruka při
 * přehmatu povolí a klouže těsně po věnci (0–1); vše v měřítku kostry. Hodnoty vyšly z polohy vrcholů sítě ruky čtyř těl proti věnci.
 */
export function rimHand(wrist: THREE.Vector3, hand: THREE.Quaternion, bones: readonly THREE.Bone[], i: number, center: THREE.Vector3, radius: number, tilt: number, angle: number, lift = 0): void {
  const s = i ? -1 : 1, size = bones[FINGERS[i]].position.length();
  along.set(s * 0.08, -0.24, 1).normalize(); inward.set(-s, 0, 0.2).normalize();
  wrist.set(s * (radius + 0.01 * lift), 0, -0.02 * lift).addScaledVector(along, -0.108 * size / PALM).addScaledVector(inward, -0.025 + 0.1 * (PALM - size));
  for (const v of [wrist, along, inward]) v.applyAxisAngle(AXIS_Z, -angle).applyAxisAngle(AXIS_X, tilt);
  wrist.add(center);
  aimHand(hand, bones, i, along, inward);
}

/** prsty ruky `i` kolem věnce silného 3 cm, palec na jeho přední straně; `lift` je při přehmatu jen povolí */
export function curlRim(bones: readonly THREE.Bone[], i: number, w = 1, lift = 0): void {
  const s = i ? -1 : 1, ease = (r: THREE.Euler, x: number, z: number) => { r.x += (x - r.x) * w; r.z += (z - r.z) * w; };
  const f = bones[FINGERS[i]].rotation, t = bones[TIPS[i]].rotation;
  ease(f, f.x, -s * (0.32 - 0.06 * lift)); ease(t, t.x, -s * (0.31 - 0.05 * lift)); ease(bones[FINGER_ENDS[i]].rotation, 0, -s * (1 - 0.35 * lift));
  ease(bones[THUMB[i]].rotation, 0.2 - 0.15 * lift, -s * (0.86 - 0.2 * lift));
}

/** nejvýš o tolik zvedne ruka věnec nad klidový úchop a o tolik ho stáhne dolů; pak přehmátne na druhou stranu rozsahu (rad) */
const RAISE = 0.4, LOWER = 1, AFTER_RAISE = -0.5, AFTER_LOWER = 0.25;
/** klidový úchop nad 9 a 3 hodinami (rad): tam jsou ramena volantu a prsty by jimi prošly */
const HOME = 0.35;
/** doba jednoho přehmatu (s) */
const REGRIP = 0.3;

/**
 * Ruce řidiče na otáčejícím se věnci: jdou s ním jen v mezích, ve kterých předloktí nezakryje výhled, a pak po jedné
 * přehmátnou. Druhá ruka zatím drží; při rychlém točení jí věnec prokluzuje.
 */
export class RimHands {
  /** natočení volantu, při kterém ruka chytla věnec v klidovém úchopu */
  private readonly grip = [0, 0];
  private moving = -1;
  private time = 0;
  private from = 0;
  private to = 0;

  /** ruka přestala držet, příště začne v klidovém úchopu */
  release(): void { this.grip.fill(0); this.moving = -1; }

  /** natočení ruky `i` na věnci (kladné doleva) a její zvednutí při přehmatu */
  at(i: number, turn: number): { angle: number; lift: number } {
    const home = i ? HOME : -HOME;
    if (this.moving !== i) return { angle: turn - this.grip[i] + home, lift: 0 };
    const t = this.time / REGRIP;
    return { angle: this.from + (this.to - this.from) * THREE.MathUtils.smootherstep(t, 0, 1) + home, lift: Math.sin(Math.PI * t) };
  }

  update(turn: number, dt: number): void {
    if (this.moving >= 0 && (this.time += dt) >= REGRIP) { this.grip[this.moving] = turn - this.to; this.moving = -1; }
    for (let i = 0; i < 2; i++) {
      if (i === this.moving) continue;
      const up = i ? 1 : -1, raised = (turn - this.grip[i]) * up, held = THREE.MathUtils.clamp(raised, -LOWER, RAISE);
      if (held !== raised) this.grip[i] = turn - held * up;
      if (this.moving >= 0) continue;
      // rovný volant: ruce se po zatáčce vrátí do klidového úchopu
      const to = raised >= RAISE ? AFTER_RAISE : raised <= -LOWER ? AFTER_LOWER : Math.abs(turn) < 0.1 && Math.abs(raised) > 0.2 ? 0 : null;
      if (to === null) continue;
      this.moving = i; this.time = 0; this.from = held * up; this.to = to * up;
    }
  }
}

/** střed předmětu v dlani ruky `i` ve světě: opak posunu zápěstí v `UltraFigure.grasp` */
export function palmPoint(out: THREE.Vector3, bones: readonly THREE.Bone[], i: number): THREE.Vector3 {
  X.copy(bones[FINGERS[i]].position).normalize();
  Y.set(i ? 1 : -1, 0, 0).addScaledVector(X, i ? -X.x : X.x).normalize();
  return bones[HAND[i]].localToWorld(out.copy(X).multiplyScalar(GRASP.along).addScaledVector(Y, GRASP.off));
}

/** sevření prstů, při kterém je mezi špičkou palce a ukazováku mezera na sousto (3–4 cm) */
export const PINCH = 0.8;
/** místo mezi špičkou palce a ukazováku při sevření `PINCH` od středu předmětu v dlani: podél prstů, k dlani a k palcové straně; roste s délkou dlaně */
export function pinchOffset(bones: readonly THREE.Bone[], i: number): [number, number, number] {
  const l = bones[FINGERS[i]].position.length();
  return [1.06 * l - GRASP.along, 0.37 * l - GRASP.off, 0.76 * l];
}
/** totéž místo ve světě */
export function pinchPoint(out: THREE.Vector3, bones: readonly THREE.Bone[], i: number): THREE.Vector3 {
  const [a, b, c] = pinchOffset(bones, i);
  X.copy(bones[FINGERS[i]].position).normalize();
  Y.set(i ? 1 : -1, 0, 0).addScaledVector(X, i ? -X.x : X.x).normalize();
  // palec je u obou rukou vpředu
  Z.crossVectors(X, Y).multiplyScalar(i ? 1 : -1);
  return bones[HAND[i]].localToWorld(out.copy(X).multiplyScalar(GRASP.along + a).addScaledVector(Y, GRASP.off + b).addScaledVector(Z, c));
}

/** prsty ruky `i`: 0 skoro rovné … 1 kolem předmětu; `ends` ohne poslední články kolem tenké tyče (rad) */
export function curlHand(bones: readonly THREE.Bone[], i: number, curl: number, w = 1, ends = 0): void {
  const s = i ? -1 : 1, set = (bone: number, z: number) => { const r = bones[bone].rotation; r.z += (z - r.z) * w; };
  set(FINGERS[i], -s * (0.06 + 0.62 * curl)); set(TIPS[i], -s * (0.08 + 0.7 * curl)); if (ends) set(FINGER_ENDS[i], -s * ends);
  const thumb = bones[THUMB[i]].rotation;
  thumb.x += (0.2 * curl - thumb.x) * w;
}
