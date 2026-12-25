import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CUT, archetypeIndex } from '../people/archetypes';
import { PART } from '../people/rig';
import { BONE, BONE_COUNT, crawlPose, newPose } from '../player/avatarPose';
import { acquireAvatarGeometry, bodyDims, makeBones, releaseAvatarGeometry } from '../player/avatarRig';

const LOOKS = [
  { body: 0, cap: 0xe9a235, skin: 0xaf7251, suit: 0x174585 },
  { body: 1, cap: 0xc74a4b, skin: 0xd3a07e, suit: 0x303365 },
  { body: 2, cap: 0x38afa9, skin: 0xe1b393, suit: 0x243f61 },
];

const LANES = [-3.55, -1.7, 2.75];
const START_STAGGER = 0.45;

/** One skeleton and material for the contestants, and one instanced pass for their wakes. */
export class SwimRacers {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.SkinnedMesh;
  private readonly wakes: THREE.InstancedMesh;
  private readonly rigs = LOOKS.map(({ body }) => {
    const dims = bodyDims(body);
    const bones = makeBones(dims);
    const anchor = new THREE.Group();
    anchor.add(bones[BONE.PELVIS]);
    return { dims, bones, anchor };
  });
  private readonly pose = newPose();
  private readonly matrix = new THREE.Matrix4();

  constructor() {
    const colors = new THREE.Color();
    const parts = LOOKS.map(({ body, cap, skin, suit }, i) => {
      const arch = archetypeIndex(body, CUT.CASUAL);
      const source = acquireAvatarGeometry(arch, 'crop', undefined, false);
      const geometry = source.clone();
      releaseAvatarGeometry(arch, 'crop', undefined, false);
      const part = geometry.attributes.aPart;
      const joints = geometry.attributes.skinIndex;
      const color = new THREE.Float32BufferAttribute(new Float32Array(part.count * 3), 3);
      for (let v = 0; v < part.count; v++) {
        const area = part.getX(v);
        colors.setHex(area === PART.HAIR ? cap : area === PART.TOP || area === PART.BOTTOM ? suit :
          area === PART.FACE ? 0x443028 : skin);
        color.setXYZ(v, colors.r, colors.g, colors.b);
        const first = i * BONE_COUNT;
        joints.setXYZW(v, first + joints.getX(v), first + joints.getY(v), first, first);
      }
      geometry.deleteAttribute('aPart');
      geometry.setAttribute('color', color);
      return geometry;
    });
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!geometry) throw new Error('Cannot combine the shared swimmer rigs.');
    geometry.userData.shared = true;
    const bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    bodyMaterial.userData.shared = true;
    this.mesh = new THREE.SkinnedMesh(geometry, bodyMaterial);
    this.mesh.name = 'stvanice-swim-racers';
    this.mesh.frustumCulled = false;
    for (const rig of this.rigs) this.mesh.add(rig.anchor);
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.rigs.flatMap(({ bones }) => bones)));
    this.group.add(this.mesh);

    const wake = new THREE.PlaneGeometry(3.2, 1.65).rotateX(-Math.PI / 2);
    wake.userData.shared = true;
    const material = new THREE.MeshBasicMaterial({ color: '#b5e5e9', transparent: true, depthWrite: false });
    material.userData.shared = true;
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWakeUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvWakeUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWakeUv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float along = 1.0 - vWakeUv.x;
          float width = abs(vWakeUv.y - 0.5);
          float crest = exp(-24.0 * abs(width - along * 0.37));
          float ripples = 0.68 + 0.32 * sin(along * 45.0);
          diffuseColor.a *= crest * ripples * smoothstep(0.0, 0.13, along) *
            (1.0 - smoothstep(0.35, 1.0, along)) * 0.52;`);
    };
    this.wakes = new THREE.InstancedMesh(wake, material, LOOKS.length);
    this.wakes.name = 'stvanice-swimmer-wakes';
    // Vlastníkem geometrií, materiálů i instance vlečných pásů je SwimRacers; disposeObject je přeskočí.
    this.mesh.userData.shared = true;
    this.wakes.userData.shared = true;
    this.wakes.frustumCulled = false;
    this.wakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.wakes);
    this.group.visible = false;
  }

  update(x: number, level: number, z: number, elapsed: number, racers: readonly { distance: number; finishAt: number | null }[]): void {
    for (let i = 0; i < this.rigs.length; i++) {
      const { anchor, bones, dims } = this.rigs[i], racer = racers[i];
      if (racer.finishAt !== null) {
        anchor.scale.setScalar(0);
        this.wakes.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
        continue;
      }
      const dx = x + racer.distance - i * START_STAGGER;
      anchor.scale.setScalar(1);
      anchor.position.set(dx, level - dims.hipY - 0.035, z + LANES[i]);
      anchor.rotation.y = Math.PI / 2;
      crawlPose(elapsed + i * 0.37, this.pose);
      bones[BONE.PELVIS].position.y = dims.hipY + this.pose.pelvisY;
      for (let j = 0; j < bones.length; j++) {
        bones[j].rotation.set(this.pose.rot[j * 3], this.pose.rot[j * 3 + 1], this.pose.rot[j * 3 + 2]);
      }
      this.wakes.setMatrixAt(i, this.matrix.makeTranslation(dx - 1.9, level + 0.045, z + LANES[i]));
    }
    this.wakes.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.skeleton.dispose();
    this.wakes.dispose();
    this.mesh.geometry.dispose();
    for (const material of Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material]) material.dispose();
    this.wakes.geometry.dispose();
    for (const material of Array.isArray(this.wakes.material) ? this.wakes.material : [this.wakes.material]) material.dispose();
  }
}
