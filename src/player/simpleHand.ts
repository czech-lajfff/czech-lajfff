// Ruka jednoduché postavy hráče: dlaň se spojenými prsty ze dvou článků a palec, celá v síti postavy. Vlastní kosti
// (zápěstí, dva články prstů, palec) visí na předloktí a ke čtrnácti kostem postavy se jen přidávají za ně.
import * as THREE from 'three';
import type { Proportions } from '../people/archetypes';
import { tube } from '../people/figure';
import { BONE, BONE_COUNT, type AvatarDims } from './avatarPose';

/** kosti jedné ruky v pořadí za kostmi postavy: levá od `BONE_COUNT`, pravá za ní */
const HAND = { WRIST: 0, NEAR: 1, FAR: 2, THUMB: 3 } as const;
export const HAND_BONES = 4;
/** vzdálenost kloubů prstů a palce od zápěstí a délka palce (násobky délky ruky) */
const KNUCKLE = 0.5, MIDDLE = 0.76, THUMB_AT = 0.1, THUMB_LEN = 0.4;
/** pokrčení prstů volné ruky a sevření kolem kelímku */
export const RELAXED = 0.32, HOLD = 0.6;

const along = (d: AvatarDims, s: number, l: number): [number, number, number] => [s * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0];

/** kosti obou rukou připojené na předloktí; stejné pořadí má `handGeometry` */
export function makeHandBones(d: AvatarDims, r: number, bones: readonly THREE.Bone[]): THREE.Bone[] {
  return [0, 1].flatMap((side) => {
    const s = side ? -1 : 1, [wrist, near, far, thumb] = Array.from({ length: HAND_BONES }, () => new THREE.Bone());
    wrist.position.set(...along(d, s, d.forearm));
    near.position.set(...along(d, s, d.handLen * KNUCKLE));
    far.position.set(...along(d, s, d.handLen * (MIDDLE - KNUCKLE)));
    thumb.position.set(...along(d, s, d.handLen * THUMB_AT)); thumb.position.z = r * 0.55;
    bones[side ? BONE.R_FOREARM : BONE.L_FOREARM].add(wrist);
    wrist.add(near, thumb); near.add(far);
    return [wrist, near, far, thumb];
  });
}

/** Ruka v klidové poloze postavy: prsty i palec natažené podél předloktí. Každý prstenec drží jedna kost, u kloubů dvě napůl. */
export function handGeometry(p: Proportions, side: 0 | 1): THREE.BufferGeometry {
  const len = p.handLen, r = p.armR, first = BONE_COUNT + side * HAND_BONES, fore = side ? BONE.R_FOREARM : BONE.L_FOREARM;
  const [W, N, F, T] = [HAND.WRIST, HAND.NEAR, HAND.FAR, HAND.THUMB].map((b) => first + b);
  const parts: { g: THREE.BufferGeometry; bones: (y: number) => [number, number] }[] = [
    {
      g: tube([[-len, r * 0.17, r * 0.44], [-len * MIDDLE, r * 0.27, r * 0.76], [-len * KNUCKLE, r * 0.36, r * 0.88], [-len * 0.12, r * 0.42, r * 0.7], [len * 0.06, r * 0.5, r * 0.56]], 6, true),
      bones: (y) => (y > 0 ? [fore, fore] : y > -len * 0.3 ? [W, W] : y > -len * 0.6 ? [W, N] : y > -len * 0.9 ? [N, F] : [F, F]),
    },
    {
      g: tube([[-len * THUMB_LEN, r * 0.13, r * 0.15], [-len * 0.22, r * 0.23, r * 0.25], [len * 0.03, r * 0.26, r * 0.32]], 4, true).translate(0, -len * THUMB_AT, r * 0.55),
      bones: () => [T, T],
    },
  ];
  const pos: number[] = [], nor: number[] = [], index: number[] = [], si: number[] = [], sw: number[] = [];
  const m = new THREE.Matrix4().makeRotationZ((side ? -1 : 1) * p.armTilt), reach = p.upperArm + p.forearm, s = side ? -1 : 1;
  m.setPosition(s * (p.shoulderX + Math.sin(p.armTilt) * reach), p.shoulderY - Math.cos(p.armTilt) * reach, 0);
  for (const { g, bones } of parts) {
    const base = pos.length / 3, q = g.attributes.position;
    for (let i = 0; i < q.count; i++) { const [a, b] = bones(q.getY(i)); si.push(a, b, 0, 0); sw.push(a === b ? 1 : 0.5, a === b ? 0 : 0.5, 0, 0); }
    g.applyMatrix4(m);
    pos.push(...q.array); nor.push(...g.attributes.normal.array); index.push(...Array.from(g.index!.array, (i) => i + base));
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  out.setIndex(index);
  return out;
}

const Z = new THREE.Vector3(0, 0, 1), rest = new THREE.Vector3(), dir = new THREE.Vector3();
/**
 * Pokrčí prsty a palec ruky: `curl` 0 natažené, `HOLD` kolem kelímku, 1 v pěst kolem tyče, záporně dlaň propnutá; palec se
 * přitom přesouvá z boku ruky proti prstům. `pinch` 1 = palec míří proti jejich špičkám, jako když drží sousto.
 */
export function curlHand(bones: readonly THREE.Bone[], side: 0 | 1, tilt: number, curl: number, pinch = 0): void {
  const at = side * HAND_BONES, s = side ? -1 : 1, c = THREE.MathUtils.clamp(curl, 0, 1), fist = Math.max(0, c - 0.8);
  bones[at + HAND.NEAR].quaternion.setFromAxisAngle(Z, -s * (0.7 * c + 2 * fist));
  bones[at + HAND.FAR].quaternion.setFromAxisAngle(Z, -s * (1.3 * c + fist));
  // podíl podél ruky, k dlani a k palcové straně
  const t = THREE.MathUtils.clamp((c - RELAXED) / (HOLD - RELAXED), 0, 1), mix = THREE.MathUtils.lerp;
  const u = mix(0.88 - 0.14 * t, PINCH_THUMB[0], pinch), v = mix(0.2 + 0.46 * t, PINCH_THUMB[1], pinch), w = mix(0.42 - 0.5 * t, PINCH_THUMB[2], pinch);
  rest.set(s * Math.sin(tilt), -Math.cos(tilt), 0);
  dir.set(-s * Math.cos(tilt), -Math.sin(tilt), 0).multiplyScalar(v).addScaledVector(rest, u); dir.z += w;
  bones[at + HAND.THUMB].quaternion.setFromUnitVectors(rest, dir.normalize());
}
/** zápěstí ruky */
export const wristOf = (bones: readonly THREE.Bone[], side: number): THREE.Bone => bones[side * HAND_BONES + HAND.WRIST];
/** sevření ruky se soustem, směr palce při něm (podél ruky, k dlani, k palcové straně) a o kolik blíž prstům než palci sousto je */
export const PINCH = 0.6;
const PINCH_THUMB = [0.88, 0.48, 0] as const, NEARER = 0.3;
const thumbTip = new THREE.Vector3();
/** místo mezi špičkami prstů a palcem, kde ruka drží sousto, ve světě; matice kostí musí být čerstvé */
export function pinchPoint(bones: readonly THREE.Bone[], side: number, d: AvatarDims, out: THREE.Vector3): THREE.Vector3 {
  const at = side * HAND_BONES, s = side ? -1 : 1, thumb = bones[at + HAND.THUMB];
  out.set(...along(d, s, d.handLen * (1 - MIDDLE))); out.z = thumb.position.z;
  return bones[at + HAND.FAR].localToWorld(out).lerp(thumb.localToWorld(thumbTip.set(...along(d, s, d.handLen * THUMB_LEN))), NEARER);
}
/** totéž místo od středu dlaně při sevření `PINCH`: podél prstů, k dlani a k palcové straně */
export function pinchOffset(bones: readonly THREE.Bone[], side: number, d: AvatarDims): [number, number, number] {
  const near = 0.7 * PINCH, far = near + 1.3 * PINCH, mix = THREE.MathUtils.lerp, l = d.handLen, [u, v, w] = PINCH_THUMB, t = THUMB_LEN / Math.hypot(u, v, w);
  const a = KNUCKLE + (MIDDLE - KNUCKLE) * Math.cos(near) + (1 - MIDDLE) * Math.cos(far), b = (MIDDLE - KNUCKLE) * Math.sin(near) + (1 - MIDDLE) * Math.sin(far);
  return [(mix(a, THUMB_AT + t * u, NEARER) - 0.5) * l, mix(b, t * v, NEARER) * l, bones[side * HAND_BONES + HAND.THUMB].position.z + NEARER * t * w * l];
}
