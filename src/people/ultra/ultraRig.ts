// Kostra postav Ultra: 14 kostí hry (BONE v player/avatarPose.ts) beze změny, k nim pomocné kosti, které si hra
// nemusí nastavovat. Poloviční kosti drží objem ramen, kyčlí, loktů a kolen (natočí se o půl úhlu sousední kosti),
// ruce mají prsty a oči se otáčejí. Pořadí musí odpovídat BONES v tools/people-ultra/rig.py (test to hlídá).
import * as THREE from 'three';
import { BONE, BONE_COUNT } from '../../player/avatarPose';

export const ULTRA_BONES = ['PELVIS', 'SPINE', 'CHEST', 'HEAD', 'L_UPPER_ARM', 'L_FOREARM', 'R_UPPER_ARM', 'R_FOREARM', 'L_THIGH', 'L_SHIN', 'L_FOOT',
  'R_THIGH', 'R_SHIN', 'R_FOOT',
  'L_EYE', 'R_EYE', 'L_SHOULDER_HALF', 'R_SHOULDER_HALF', 'L_ELBOW_HALF', 'R_ELBOW_HALF', 'L_HIP_HALF', 'R_HIP_HALF',
  'L_KNEE_HALF', 'R_KNEE_HALF', 'L_HAND', 'R_HAND', 'L_FINGERS', 'R_FINGERS', 'L_FINGERTIPS', 'R_FINGERTIPS',
  'L_THUMB', 'R_THUMB', 'L_TOES', 'R_TOES'] as const;
export type UltraBoneName = (typeof ULTRA_BONES)[number];
/** poslední články prstů levé a pravé ruky; nejsou v datech, doplní je `splitFingertips` */
export const FINGER_ENDS = [ULTRA_BONES.length, ULTRA_BONES.length + 1] as const;

/** rodič pomocné kosti (index) */
const PARENT: Partial<Record<UltraBoneName, UltraBoneName>> = {
  L_EYE: 'HEAD', R_EYE: 'HEAD', L_SHOULDER_HALF: 'CHEST', R_SHOULDER_HALF: 'CHEST',
  L_ELBOW_HALF: 'L_UPPER_ARM', R_ELBOW_HALF: 'R_UPPER_ARM', L_HIP_HALF: 'PELVIS', R_HIP_HALF: 'PELVIS',
  L_KNEE_HALF: 'L_THIGH', R_KNEE_HALF: 'R_THIGH', L_HAND: 'L_FOREARM', R_HAND: 'R_FOREARM',
  L_FINGERS: 'L_HAND', R_FINGERS: 'R_HAND', L_FINGERTIPS: 'L_FINGERS', R_FINGERTIPS: 'R_FINGERS',
  L_THUMB: 'L_HAND', R_THUMB: 'R_HAND', L_TOES: 'L_FOOT', R_TOES: 'R_FOOT',
};
const HALF_OF: Partial<Record<UltraBoneName, number>> = {
  L_SHOULDER_HALF: BONE.L_UPPER_ARM, R_SHOULDER_HALF: BONE.R_UPPER_ARM, L_ELBOW_HALF: BONE.L_FOREARM, R_ELBOW_HALF: BONE.R_FOREARM,
  L_HIP_HALF: BONE.L_THIGH, R_HIP_HALF: BONE.R_THIGH, L_KNEE_HALF: BONE.L_SHIN, R_KNEE_HALF: BONE.R_SHIN,
};

const REST = new THREE.Quaternion();

/** kost s polovičním natočením předlohy; počítá se při aktualizaci matic, takže platí pro každou cestu, která kosti mění */
class HalfBone extends THREE.Bone {
  /** pořadí předlohy mezi dětmi společného rodiče: podle něj ji najde kopie kostry (do prvního přepočtu matic se jí nesmí odebrat dítě kosti) */
  private at = -1;
  /** kopie (Object3D.clone, SkeletonUtils.clone) vzniká bez předlohy a najde si ji až ve své vlastní kostře */
  constructor(private source: THREE.Bone | null = null) { super(); }
  override copy(from: this, recursive?: boolean): this {
    super.copy(from, recursive);
    this.source = null;
    this.at = from.source ? from.parent?.children.indexOf(from.source) ?? -1 : from.at;
    return this;
  }
  override updateMatrix(): void {
    const source = this.source ??= (this.parent?.children[this.at] as THREE.Bone | undefined) ?? null;
    if (source) this.quaternion.slerpQuaternions(REST, source.quaternion, 0.5);
    super.updateMatrix();
  }
}

export const ultraBone = (name: UltraBoneName): number => ULTRA_BONES.indexOf(name);

/** O kolik se kosti ve stoji posunou z klidové pózy dat (m): kostra hry má klouby jinde než síť, hlavně ramena. `joints` = klouby kostry hry. */
export function standShift(joints: readonly (readonly number[])[], rest: readonly (readonly number[])[]): (readonly [number, number, number])[] {
  const out: (readonly [number, number, number])[] = [];
  for (let i = 0; i < ULTRA_BONES.length; i++) out.push(i < BONE_COUNT ? [joints[i][0] - rest[i][0], joints[i][1] - rest[i][1], joints[i][2] - rest[i][2]] : out[ULTRA_BONES.indexOf(PARENT[ULTRA_BONES[i]]!)]);
  return [...out, ...FINGER_ENDS.map((_, i) => out[ULTRA_BONES.indexOf(i ? 'R_FINGERTIPS' : 'L_FINGERTIPS')])];
}

export interface UltraSkeleton {
  bones: THREE.Bone[];
  skeleton: THREE.Skeleton;
  /** odpojí pomocné kosti od kostry hry a uvolní texturu kostí */
  dispose(): void;
}

/** Ke kostem hry přidá pomocné; `rest` = polohy všech kostí v klidové póze ve metrech (extras souboru GLB). */
export function extendSkeleton(game: readonly THREE.Bone[], rest: readonly (readonly number[])[]): UltraSkeleton {
  const bones = [...game];
  for (let i = BONE_COUNT; i < ULTRA_BONES.length; i++) {
    const name = ULTRA_BONES[i], half = HALF_OF[name];
    const bone = half === undefined ? new THREE.Bone() : new HalfBone(game[half]);
    const parent = ULTRA_BONES.indexOf(PARENT[name]!), a = rest[i], b = rest[parent];
    bone.name = `ultra-${name}`;
    bone.position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    bones[parent].add(bone);
    bones.push(bone);
  }
  FINGER_ENDS.forEach((at, i) => {
    const bone = new THREE.Bone(), parent = ULTRA_BONES.indexOf(i ? 'R_FINGERTIPS' : 'L_FINGERTIPS'), b = rest[parent], a = rest[at] ?? b;
    bone.name = `ultra-${i ? 'R' : 'L'}_FINGERENDS`;
    bone.position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    bones[parent].add(bone);
    bones.push(bone);
  });
  // Klidové matice přímo z poloh kloubů: kostra hry může být při připojení uprostřed libovolné pózy.
  const inverses = bones.map((_, i) => rest[i] ?? rest[ULTRA_BONES.indexOf(i === FINGER_ENDS[1] ? 'R_FINGERTIPS' : 'L_FINGERTIPS')]).map(p => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
  const skeleton = new THREE.Skeleton(bones, inverses);
  return {
    bones, skeleton,
    dispose() {
      for (let i = BONE_COUNT; i < bones.length; i++) bones[i].removeFromParent();
      skeleton.dispose();
    },
  };
}
