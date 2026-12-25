import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it, vi } from 'vitest';
import { buildMirrorMaze } from '../../src/attractions/MirrorMaze';
import { BODIES } from '../../src/people/archetypes';
import { fadeMaterial, type FirstPersonCut } from '../../src/people/ultra/ultraMaterials';
import { mirrorImage } from '../../src/people/ultra/ultraMirror';
import { extendSkeleton, ultraBone, type UltraBoneName } from '../../src/people/ultra/ultraRig';
import type { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { Avatar } from '../../src/player/Avatar';
import { BONE } from '../../src/player/avatarPose';

const b = readFileSync(`public/people-ultra/${BODIES[0].id}.glb`);
const REST: number[][] = JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
const HALVES: [UltraBoneName, number][] = [['L_SHOULDER_HALF', BONE.L_UPPER_ARM], ['R_SHOULDER_HALF', BONE.R_UPPER_ARM], ['L_ELBOW_HALF', BONE.L_FOREARM], ['R_ELBOW_HALF', BONE.R_FOREARM],
  ['L_HIP_HALF', BONE.L_THIGH], ['R_HIP_HALF', BONE.R_THIGH], ['L_KNEE_HALF', BONE.L_SHIN], ['R_KNEE_HALF', BONE.R_SHIN]];
const bend = (bones: readonly THREE.Bone[], k: number) => bones.forEach((bone, i) => bone.quaternion.setFromEuler(new THREE.Euler(k * (0.2 + i * 0.03), 0, k * 0.1)));
const half = (q: THREE.Quaternion) => new THREE.Quaternion().slerp(q, 0.5);

/** poloviční kosti kopie leží mezi kostmi kopie, ne originálu */
function follows(copy: THREE.Object3D, bones: readonly THREE.Bone[]): void {
  for (const [name, of] of HALVES) {
    const found: THREE.Object3D[] = [];
    copy.traverse((o) => { if (o.name === `ultra-${name}`) found.push(o); });
    expect(found, name).toHaveLength(1);
    expect(found[0].quaternion.angleTo(half(bones[of].quaternion)), name).toBeLessThan(1e-6);
    expect(found[0].quaternion.angleTo(new THREE.Quaternion()), name).toBeGreaterThan(0.01);
  }
}

describe('kopie postavy Ultra', () => {
  it('poloviční kosti sledují kostru kopie, i kopie z kopie', () => {
    const avatar = new Avatar(), rig = extendSkeleton(avatar.bones, REST);
    bend(avatar.bones, 1); avatar.root.updateMatrixWorld(true);
    const first = clone(avatar.mesh) as THREE.SkinnedMesh, second = clone(first) as THREE.SkinnedMesh;
    for (const [copy, k] of [[first, -1.7], [second, 2.3]] as const) {
      bend(copy.skeleton.bones, k); copy.updateMatrixWorld(true);
      follows(copy, copy.skeleton.bones);
    }
    // originál zůstává u svých kostí a kopie přežije i jeho odpojení
    avatar.root.updateMatrixWorld(true);
    for (const [name, of] of HALVES) expect(rig.bones[ultraBone(name)].quaternion.angleTo(half(avatar.bones[of].quaternion)), name).toBeLessThan(1e-6);
    rig.dispose();
    bend(first.skeleton.bones, 0.6); first.updateMatrixWorld(true);
    follows(first, first.skeleton.bones);
    avatar.dispose();
  });
  it('zrcadlové bludiště kreslí obraz hráče v Ultra a drží jeho pózu', () => {
    const avatar = new Avatar(), rig = extendSkeleton(avatar.bones, REST), maze = buildMirrorMaze(avatar, () => {}, () => {}), image = maze.scene.getObjectByName('maze-reflection')!;
    for (const k of [1, -0.8]) {
      bend(avatar.bones, k); avatar.root.updateMatrixWorld(true);
      (maze.scene.onBeforeRender as () => void)(); maze.scene.updateMatrixWorld(true);
      follows(image, avatar.bones);
    }
    rig.dispose(); avatar.dispose();
  });
  it('podrobný obraz v zrcadle převezme pózu, výraz i předměty a z první osoby zůstane celý', () => {
    const avatar = new Avatar(), rig = extendSkeleton(avatar.bones, REST), group = new THREE.Group();
    const first: FirstPersonCut = { value: new THREE.Vector4(0, 1, 0, 1), arm: { value: new THREE.Vector4() } }, material = new THREE.MeshStandardMaterial();
    fadeMaterial(material, { value: 0.3 }, first, { value: new THREE.Vector2() });
    const geometry = new THREE.BoxGeometry(), body = [0, 1].map(() => { const m = new THREE.SkinnedMesh(geometry, material); m.bind(rig.skeleton, new THREE.Matrix4()); m.morphTargetInfluences = [0, 0]; group.add(m); return m; });
    const badge = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()); badge.layers.disableAll(); avatar.bones[BONE.CHEST].add(badge);
    avatar.root.add(group);
    const figure = { mirror: (root: THREE.Object3D) => mirrorImage(root, [avatar.bones[BONE.SPINE], avatar.bones[BONE.HEAD]], (o) => o === badge ? 1 : o.layers.mask) };
    vi.spyOn(avatar, 'detailed', 'get').mockReturnValue(figure as unknown as UltraFigure);
    const maze = buildMirrorMaze(avatar, () => {}, () => {}), reflected = maze.scene.getObjectByName('maze-reflection')!, render = maze.scene.onBeforeRender as () => void;
    bend(avatar.bones, 1); avatar.bones[BONE.HEAD].scale.setScalar(1e-3); body[0].morphTargetInfluences![1] = 0.7; avatar.root.position.set(1, 0, -3); avatar.root.rotation.y = 0.4;
    avatar.root.updateMatrixWorld(true); render();
    const image = () => reflected.children.find((o) => o !== reflected.children[0])!, skinned = () => { const out: THREE.SkinnedMesh[] = []; image().traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).geometry === geometry) out.push(o as THREE.SkinnedMesh); }); return out; };
    expect([reflected.children.length, reflected.children[0].visible, image().visible]).toEqual([2, false, true]);
    follows(image(), avatar.bones);
    const [a, b] = skinned();
    expect(a.skeleton).toBe(b.skeleton); expect(a.skeleton).not.toBe(rig.skeleton);
    expect(a.skeleton.bones[BONE.HEAD].scale.x).toBe(1);
    expect([a.morphTargetInfluences![1], b.morphTargetInfluences![1]]).toEqual([0.7, 0]);
    // obraz stojí proti hráči za rovinou zrcadla x = 4
    expect(image().getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(7);
    // vlastní uniformy, stejný program
    const compile = (m: THREE.Material) => { const sh = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '' }; m.onBeforeCompile(sh as never, null as never); return sh.uniforms; };
    const copy = a.material as THREE.Material;
    expect(copy).not.toBe(material); expect(copy.customProgramCacheKey()).toBe(material.customProgramCacheKey());
    expect([compile(copy).uFade.value, compile(copy).uFirst.value.w, compile(material).uFirst.value.w]).toEqual([1, 0, 1]);
    // předmět v ruce, který přibude, je hned i v zrcadle
    const cup = new THREE.Mesh(geometry); cup.name = 'cup'; avatar.root.add(cup); render();
    expect(reflected.children).toHaveLength(2); expect(image().getObjectByName('cup')).toBeDefined();
    // bez podrobné postavy zastoupí obraz jednoduchá síť
    vi.mocked(Object.getOwnPropertyDescriptor(avatar, 'detailed')!.get!).mockReturnValue(null); render();
    expect(reflected.children).toHaveLength(1); expect(reflected.children[0].visible).toBe(true);
    vi.restoreAllMocks(); rig.dispose(); avatar.dispose();
  });
});
