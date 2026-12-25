// Jídlo a pití v ruce hráče: kde věc je mezi klidem před tělem a ústy, jak ji ruce drží a jak k ní dosáhne paže jednoduché
// postavy. Podrobná postava bere tytéž úchopy přes `UltraFigure.grasp`. Vše v soustavě postavy a v měřítku její kostry.
import * as THREE from 'three';
import { BONE, type AvatarDims } from './avatarPose';
import type { HandGrip } from './crewPose';
import { HOLD } from './simpleHand';

export type SnackItem = 'mug' | 'cup' | 'trdelnik' | 'tray';
/** `bite` = jak blízko úst věc je (0 v klidu před tělem, 1 u úst); `left` = kolik jídla nebo pití zbývá (výchozí 1) */
export interface SnackPose { item: SnackItem; bite: number; left?: number }

/**
 * Rozměry kolem úchopu (m): poloměr věci v ruce, výška okraje nad úchopem a poloměr okraje, u kterého jsou ústa, a sklon u úst
 * s plnou a prázdnou nádobou (rad). Trdelník se kouše shora a zkracuje se, úchop na spodní třetině zůstává.
 */
const HELD = {
  mug: { r: 0.034, top: 0.045, rim: 0.04, tilt: [0.35, 0.95] },
  cup: { r: 0.04, top: 0.07, rim: 0.0475, tilt: [0.3, 0.85] },
  trdelnik: { r: 0.035, top: 0.108, rim: 0.02, tilt: [0.5, 0.35] },
} as const;
/** nejkratší zbytek trdelníku nad úchopem */
const STUB = 0.035;
/**
 * O kolik se ruka cestou k ústům stočí před tělo (rad), o kolik se prsty zvednou, o kolik níž věc chytí (m) a o kolik se její
 * dráha vyklene dopředu (m). U úst drží věc z boku a zespodu, aby zepředu nezakryla nádobu ani pusu.
 */
const TURN = 0.15, RISE = 0.4, LOW = 0.018, ARC = 0.07;
/** o kolik níž drží věc podrobná ruka (m): je užší než rukavice jednoduché postavy a prsty by hrnek i trdelník zepředu schovaly */
const FINE_LOW = { mug: 0.034, cup: 0.01, trdelnik: 0.02 } as const;

/** o kolik je střed kousku klobásy pod středem rtů (m), aby nezakryl horní ret ani nos */
const SINK = 0.008;

/** Ruka a tvář, podle kterých se počítá úchop. */
export interface SnackBody {
  /** podrobná postava */
  fine: boolean;
  /** střed rtů v soustavě kosti hlavy */
  lips: THREE.Vector3;
  /** místo mezi palcem a špičkami prstů od bodu úchopu: podél prstů, k dlani a k palcové straně */
  pinch: readonly [number, number, number];
  /** sevření, při kterém je místo změřené */
  curl: number;
}
/** směr prstů a dlaně pravé ruky, která bere klobásu z tácku, a u úst: dlaní k tváři a palcem nahoru, aby zepředu nezakryla kousek ani nos */
const PICK = { f: [0.55, -0.35, 0.7], n: [0.45, -0.75, -0.4] } as const, BITE = { f: [0.58, 0.6, -0.58], n: [-0.74, 0.1, -0.62] } as const;

const ONE = new THREE.Vector3(1, 1, 1), X = new THREE.Vector3(1, 0, 0), M = new THREE.Matrix4(), B = new THREE.Matrix4();
const mouth = new THREE.Vector3(), chest = new THREE.Vector3(), f = new THREE.Vector3(), n = new THREE.Vector3(), at = new THREE.Vector3(), up = new THREE.Vector3();
const chain = (bones: readonly THREE.Bone[], list: readonly number[]): THREE.Matrix4 => {
  B.identity();
  for (const j of list) B.multiply(M.compose(bones[j].position, bones[j].quaternion, ONE));
  return B;
};
const TORSO = [BONE.PELVIS, BONE.SPINE, BONE.CHEST], HEAD = [...TORSO, BONE.HEAD];

/** o kolik se u úst skloní nebo zakloní hlava (rad): k jídlu dopředu, při pití dozadu, u vysokého kelímku a u dna víc */
export function snackNod({ item, bite, left = 1 }: SnackPose): number {
  return bite * (item === 'mug' ? -0.12 - 0.16 * (1 - left) : item === 'cup' ? -0.2 - 0.16 * (1 - left) : item === 'trdelnik' ? 0.12 : 0.16);
}

/** úchopy (0 levá, 1 pravá; null = ruka je volná) a poloha věci */
export interface SnackHold { grips: [HandGrip | null, HandGrip | null]; /** ruka, která věc drží */ side: 0 | 1; at: THREE.Vector3; turn: THREE.Quaternion }
export const newSnackHold = (): SnackHold => ({ grips: [null, null], side: 1, at: new THREE.Vector3(), turn: new THREE.Quaternion() });

/** loket dolů a před bok, aby předloktí neprošlo trupem; `out` = o kolik víc od těla */
const grip = (side: 0 | 1, p: THREE.Vector3, curl: number, out = 0): HandGrip => ({ at: p.toArray(), fingers: f.toArray(), palm: n.toArray(), curl, elbow: [(side ? -1 : 1) * (0.6 + 0.5 * out), -1, 0.3] });

/** Kam patří věc a ruce při právě nastavené póze trupu a hlavy; `k` převádí metry na měřítko kostry. */
export function snackHold(bones: readonly THREE.Bone[], d: AvatarDims, { item, bite, left = 1 }: SnackPose, k: number, out: SnackHold, body: SnackBody): SnackHold {
  const size = d.height / 1.75;
  // ústa hledají kosti, takže sedí i při chůzi a pohledu stranou
  mouth.copy(body.lips).applyMatrix4(chain(bones, HEAD));
  chain(bones, TORSO);
  chest.setFromMatrixPosition(B);
  // v klidu je věc před tělem v úrovni spodních žeber a trup se s ní jen veze, neklopí ji
  const rest = d.shoulderY - bones[BONE.PELVIS].position.y;
  const place = (x: number, down: number, z: number) => at.set(x * size, bones[BONE.PELVIS].position.y + rest - down * size, chest.z + z * size);
  if (item === 'tray') {
    out.side = 0;
    place(0.07, 0.3, 0.3);
    out.at.copy(at); out.turn.identity();
    // tácek leží na levé dlani a prstech
    f.set(-0.45, 0, 0.9).normalize(); n.set(0, 1, 0);
    out.grips[0] = grip(0, at.addScaledVector(n, -0.031 * k), -0.38); // záporně = prsty propnuté, špičkami by tácek propíchly
    // pravá ruka vezme sousto z bližšího konce klobásy mezi palec a prsty a donese ho ke rtům
    at.copy(out.at); at.x -= 0.085 * k; at.y += 0.03 * k;
    const far = at.z;
    mouth.y -= SINK * k;
    at.lerp(mouth, bite); at.z = far + (mouth.z + 0.012 * k - far) * bite + ARC * size * 4 * bite * (1 - bite);
    f.fromArray(PICK.f).lerp(up.fromArray(BITE.f), bite).normalize();
    n.fromArray(PICK.n).lerp(up.fromArray(BITE.n), bite); n.addScaledVector(f, -n.dot(f)).normalize();
    at.addScaledVector(f, -body.pinch[0]).addScaledVector(n, -body.pinch[1]).addScaledVector(up.crossVectors(f, n), -body.pinch[2]);
    out.grips[1] = grip(1, at, body.curl);
    return out;
  }
  const h = HELD[item], full = item === 'trdelnik', top = (full ? STUB + (h.top - STUB) * left : h.top) * k;
  const tilt = bite * bite * (h.tilt[1] + (h.tilt[0] - h.tilt[1]) * left);
  out.side = 1; out.grips[0] = null;
  out.turn.setFromAxisAngle(X, -tilt);
  // bližší okraj věci u rtů
  n.set(0, top, -h.rim * k).applyQuaternion(out.turn);
  mouth.sub(n); mouth.z += 0.004 * k;
  place(-0.1, 0.27, 0.27).lerp(mouth, bite); at.z += ARC * size * 4 * bite * (1 - bite);
  out.at.copy(at);
  const yaw = 0.5 + TURN * bite;
  f.set(Math.sin(yaw), 0.12 + RISE * bite, Math.cos(yaw)).normalize(); n.set(Math.cos(yaw), 0, -Math.sin(yaw)); n.addScaledVector(f, -n.dot(f)).normalize();
  // ruka se naklání s nádobou
  f.applyQuaternion(out.turn); n.applyQuaternion(out.turn);
  out.grips[1] = grip(1, at.addScaledVector(n, (0.012 - h.r) * k).addScaledVector(up.set(0, 1, 0).applyQuaternion(out.turn), (body.fine ? -FINE_LOW[item] : full ? 0 : item === 'mug' ? -0.014 : -0.01) * k - LOW * k * bite), body.fine ? 0.8 : HOLD, bite);
  return out;
}

const S = new THREE.Vector3(), dir = new THREE.Vector3(), pole = new THREE.Vector3(), elbow = new THREE.Vector3(), rest = new THREE.Vector3(), wrist = new THREE.Vector3(), q = new THREE.Quaternion(), inv = new THREE.Quaternion(), upper = new THREE.Quaternion(), fore = new THREE.Quaternion(), hand = new THREE.Quaternion();
const palm = new THREE.Vector3(), fingers = new THREE.Vector3(), now = new THREE.Vector3(), turned = new THREE.Vector3();
/** jak daleko od bodu úchopu je střed ruky jednoduché postavy (m): sevřená ruka na povrchu věci, plochá pod tácek */
export const THICK = 0.027;
const FLAT = 0.014;
/** o kolik se zápěstí nejvýš ohne (rad) */
const BEND = 0.85;

/** kolik chybělo ruce k věci při posledním `reachSimple` (m); 0 = dosáhla */
export let missedBy = 0;

/**
 * Paže jednoduché postavy podle úchopu `g`: dlaň k věci, prsty podél úchopu, pokud to zápěstí `W` dovolí, loket dolů a před
 * bok; `w` = váha proti současné póze. Vrací v `to`, kam míří střed dlaně.
 */
export function reachSimple(bones: readonly THREE.Bone[], W: THREE.Bone, d: AvatarDims, side: 0 | 1, g: HandGrip, k: number, w: number, to: THREE.Vector3): THREE.Vector3 {
  const s = side ? -1 : 1, U = bones[side ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM], F = bones[side ? BONE.R_FOREARM : BONE.L_FOREARM], a = d.upperArm, b = d.forearm;
  fingers.set(...g.fingers).normalize(); palm.set(...g.palm); palm.addScaledVector(fingers, -palm.dot(fingers)).normalize();
  to.set(...g.at).addScaledVector(palm, (g.curl < 0 ? FLAT : -THICK) * k);
  chain(bones, TORSO);
  inv.setFromRotationMatrix(B).invert();
  S.copy(U.position).applyMatrix4(B);
  now.copy(fingers);
  // zápěstí se nejdřív hledá pro přesně natočenou ruku; když by se ohnulo moc, ruka se srovná k předloktí a hledá se znovu
  for (let i = 0; ; i++) {
    wrist.copy(to).addScaledVector(now, -d.handLen * 0.5);
    dir.copy(wrist).sub(S);
    missedBy = Math.max(0, dir.length() - (a + b));
    const l = THREE.MathUtils.clamp(dir.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999), cos = (a * a + l * l - b * b) / (2 * a * l);
    dir.normalize();
    pole.set(...(g.elbow ?? [s * 0.5, -1, 0])); pole.z -= 0.4; pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    elbow.copy(dir).multiplyScalar(cos).addScaledVector(pole, Math.sqrt(Math.max(0, 1 - cos * cos)));
    dir.multiplyScalar(l).addScaledVector(elbow, -a).normalize();
    const angle = dir.angleTo(fingers);
    if (angle <= BEND) turned.copy(fingers);
    else turned.copy(dir).multiplyScalar(Math.sin(angle - BEND)).addScaledVector(fingers, Math.sin(BEND)).normalize();
    // ruka i předloktí musí vyjít ze stejného zápěstí, jinak by věc minula ústa
    if (i > 7 || turned.distanceToSquared(now) < 1e-5) break;
    now.copy(turned);
  }
  rest.set(s * Math.sin(d.armTilt), -Math.cos(d.armTilt), 0);
  // všechno do soustavy hrudníku, v předklonu a vleže se od světové hodně liší
  upper.setFromUnitVectors(rest, elbow.applyQuaternion(inv));
  dir.applyQuaternion(inv); now.applyQuaternion(inv); palm.applyQuaternion(inv);
  inv.copy(upper).invert();
  fore.setFromUnitVectors(rest, dir.applyQuaternion(inv));
  now.applyQuaternion(inv); palm.applyQuaternion(inv);
  // předloktí se kolem své osy stočí dlaní k věci (v klidu míří k tělu), zbytek natočení udělá zápěstí
  twistTo(fore, dir, palm, s, d.armTilt);
  inv.copy(fore).invert();
  now.applyQuaternion(inv); palm.applyQuaternion(inv);
  hand.setFromUnitVectors(rest, now);
  twistTo(hand, now, palm, s, d.armTilt);
  U.quaternion.slerp(upper, w); F.quaternion.slerp(fore, w); W.quaternion.identity().slerp(hand, w);
  return to;
}

const want = new THREE.Vector3(), have = new THREE.Vector3(), cross = new THREE.Vector3();
/** stočí `turn` kolem osy `axis`, aby dlaň mířila k `to` */
function twistTo(turn: THREE.Quaternion, axis: THREE.Vector3, to: THREE.Vector3, s: number, tilt: number): void {
  want.copy(to).addScaledVector(axis, -to.dot(axis));
  if (want.lengthSq() < 1e-4) return;
  have.set(-s * Math.cos(tilt), -Math.sin(tilt), 0).applyQuaternion(turn);
  const angle = Math.atan2(axis.dot(cross.crossVectors(have, want.normalize())), have.dot(want));
  turn.premultiply(q.setFromAxisAngle(axis, angle));
}
