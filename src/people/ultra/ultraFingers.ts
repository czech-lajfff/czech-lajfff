// Třetí článek prstů: data mají jen kloub u dlaně a prostřední kloub, takže se špičky nemohly ovinout kolem tenkého
// předmětu (věnec volantu). Při načtení těla se váhy špičky rozdělí na dvě kosti; bez pohybu nové kosti se tvar nezmění.
import * as THREE from 'three';
import { FINGER_ENDS, ultraBone } from './ultraRig';

/** kde na délce od prostředního kloubu ke špičce leží poslední kloub a jak široký je přechod vah */
const JOINT = 0.45, SOFT = 0.12;
/** šířka pásu napříč rukou, ve kterém se hledá délka prstu (m) */
const LANE = 0.004;

/** doplní do `rest` (klidové polohy kostí) poslední klouby obou rukou a přidělí jim vrcholy kůže `g` */
export function splitFingertips(g: THREE.BufferGeometry, rest: number[][], across: Record<'L' | 'R', number[]>): void {
  const p = g.getAttribute('position'), bone = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
  const v = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), root = new THREE.Vector3();
  for (const [i, hand] of (['L', 'R'] as const).entries()) {
    const tips = ultraBone(`${hand}_FINGERTIPS`), end = FINGER_ENDS[i], own: { i: number; slot: number }[] = [];
    root.fromArray(rest[tips]); side.fromArray(across[hand]).normalize(); dir.set(0, 0, 0);
    for (let k = 0; k < p.count; k++) for (let c = 0; c < 4; c++) if (bone.getComponent(k, c) === tips && weight.getComponent(k, c) > 0) {
      own.push({ i: k, slot: c });
      dir.addScaledVector(v.fromBufferAttribute(p, k).sub(root), weight.getComponent(k, c));
    }
    dir.normalize();
    const lane = (k: number) => Math.round(v.fromBufferAttribute(p, k).sub(root).dot(side) / LANE), long = new Map<number, number>();
    for (const o of own) { const a = lane(o.i), t = v.dot(dir); for (const n of [a - 1, a, a + 1]) long.set(n, Math.max(long.get(n) ?? 0, t)); }
    let mean = 0;
    for (const o of own) mean += long.get(lane(o.i))! / own.length;
    rest[end] = root.clone().addScaledVector(dir, mean * JOINT).toArray();
    for (const o of own) {
      const length = long.get(lane(o.i))!, share = THREE.MathUtils.smoothstep(v.dot(dir) / Math.max(length, 1e-4), JOINT - SOFT, JOINT + SOFT);
      if (share <= 0) continue;
      const w = weight.getComponent(o.i, o.slot);
      if (share >= 1) { bone.setComponent(o.i, o.slot, end); continue; }
      const free = [0, 1, 2, 3].find((c) => weight.getComponent(o.i, c) === 0);
      if (free === undefined) { if (share > 0.5) bone.setComponent(o.i, o.slot, end); continue; }
      const moved = Math.round(w * share * 255) / 255;
      weight.setComponent(o.i, o.slot, w - moved); weight.setComponent(o.i, free, moved); bone.setComponent(o.i, free, end);
    }
  }
}
