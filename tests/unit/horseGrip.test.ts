// Ruce podrobné postavy (Ultra) na tyči kolotočového koně: měří se síť ruky, ne kosti.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { bodyOf } from '../../src/people/ultra/ultraAssets';
import { aimHand, curlHand, reachArm } from '../../src/people/ultra/ultraReach';
import { extendSkeleton, FINGER_ENDS, ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { HORSE_RIG, horsePose } from '../../src/player/horsePose';

const SECTORS = 12;
const adults = BODIES.map((b, i) => [b.id, i, b.kind] as const).filter(([, , kind]) => kind !== 'child');

describe('ruce na tyči koně v Ultra', () => {
  it.each(adults)('%s: prsty tyč obejmou a neprojdou jejím středem', async (id, index) => {
    const file = readFileSync(`public/people-ultra/${id}.glb`), body = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, ''));
    const d = bodyDims(index), bones = makeBones(d), rig = extendSkeleton(bones, body.bones), root = new THREE.Group(), out = newPose();
    root.add(bones[0]);
    for (const i of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[i].rotation.order = 'YXZ';
    const grips = horsePose(d, 1, 0, out);
    for (let i = 0; i < out.rot.length / 3; i++) bones[i].rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]);
    bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
    // totéž co UltraFigure.grasp
    grips.forEach((g, i) => {
      const fingers = new THREE.Vector3(...g.fingers).normalize(), palm = new THREE.Vector3(...g.palm).normalize();
      const wrist = new THREE.Vector3(...g.at).addScaledVector(fingers, -0.082).addScaledVector(palm, -0.032);
      reachArm(rig.bones, i, wrist, aimHand(new THREE.Quaternion(), rig.bones, i, fingers, palm));
      curlHand(rig.bones, i, g.curl);
    });
    root.updateMatrixWorld(true); rig.skeleton.update();
    const geometry = body.parts.get('skin')!.geometry, mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    mesh.bind(rig.skeleton, new THREE.Matrix4());
    const p = geometry.getAttribute('position'), joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight'), v = new THREE.Vector3();
    for (const [i, side] of (['L', 'R'] as const).entries()) {
      const hand = new Set<number>([...(['HAND', 'FINGERS', 'FINGERTIPS', 'THUMB'] as const).map((b) => ultraBone(`${side}_${b}`)), FINGER_ENDS[i]]);
      const near = new Array<number>(SECTORS).fill(Infinity);
      for (let q = 0; q < p.count; q++) {
        if (![0, 1, 2, 3].some((c) => weights.getComponent(q, c) > 0.3 && hand.has(joints.getComponent(q, c)))) continue;
        mesh.applyBoneTransform(q, v.fromBufferAttribute(p, q));
        if (Math.abs(v.y - HORSE_RIG.hands[i]) > 0.05) continue;
        const z = v.z - HORSE_RIG.pole, at = Math.floor(((Math.atan2(v.x, z) + Math.PI) / (2 * Math.PI)) * SECTORS) % SECTORS;
        near[at] = Math.min(near[at], Math.hypot(v.x, z));
      }
      const text = near.map((r) => (r > 0.09 ? '--' : Math.round(r * 1000))).join(' ');
      // sevření: ruka je do 5 cm od osy aspoň na 150° obvodu (menší ruce mají kratší prsty)
      expect(near.filter((r) => r < 0.05).length, `${side} ${text}`).toBeGreaterThanOrEqual(5);
      expect(Math.min(...near), `${side} ${text}`).toBeGreaterThan(0.013);
    }
  });
});
