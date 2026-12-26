// Ruce podrobné postavy (Ultra) na žerdi kajakového pádla po celý záběr: měří se síť ruky, ne kosti.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { bodyOf } from '../../src/people/ultra/ultraAssets';
import { aimHand, curlHand, graspWrist, reachArm, trunkGap, trunkOf } from '../../src/people/ultra/ultraReach';
import { extendSkeleton, FINGER_ENDS, ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { paddleGrips, paddlePose } from '../../src/player/paddlePose';
import { Paddling } from '../../src/vehicles/Paddling';

const adults = BODIES.map((b, i) => [b.id, i, b.kind] as const).filter(([, , kind]) => kind !== 'child');

describe('ruce na kajakovém pádle v Ultra', () => {
  it.each(adults)('%s: prsty žerď obejmou zepředu i zespodu a dlaň leží na ní', async (id, index) => {
    const file = readFileSync(`public/people-ultra/${id}.glb`), body = bodyOf(await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, ''));
    const d = bodyDims(index), bones = makeBones(d), rig = extendSkeleton(bones, body.bones), root = new THREE.Group();
    root.add(bones[0]);
    for (const i of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[i].rotation.order = 'YXZ';
    const geometry = body.parts.get('skin')!.geometry, mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    const p = geometry.getAttribute('position'), joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight');
    const v = new THREE.Vector3(), axis = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
    // vrcholy ruky: 0 dlaň, 1–3 články prstů (palec se neměří)
    const verts = (['L', 'R'] as const).map((side, i) => {
      const parts = [ultraBone(`${side}_HAND`), ultraBone(`${side}_FINGERS`), ultraBone(`${side}_FINGERTIPS`), FINGER_ENDS[i]], found: [number, number][] = [];
      for (let q = 0; q < p.count; q++) {
        let part = -1, most = 0.3;
        for (const c of [0, 1, 2, 3]) { const k = parts.indexOf(joints.getComponent(q, c)), n = weights.getComponent(q, c); if (k >= 0 && n > most) { most = n; part = k; } }
        if (part >= 0) found.push([q, part]);
      }
      return found;
    });
    const slip = [0, 0];
    let slipped = 0, near = Infinity;
    const trunk = trunkOf((body.parts.get('coat') ?? body.parts.get('jacket')!).geometry, d);
    for (const scale of [...BODIES[index].scale, 1]) {
      const paddling = new Paddling('kayak', [0, 0.02, -0.2]);
      for (let step = 0; step < 120; step++) {
        if (step) paddling.stroke.update(1 / 60, 1, 0, 0.6);
        const out = newPose(), [l, r] = paddling.rig().grips;
        const at = ([x, y, z]: readonly number[]): [number, number, number] => [x / scale, y / scale, z / scale];
        const held = { grips: [at(l), at(r)] as const };
        const grips = paddleGrips(held);
        paddlePose(d, held, 0, out, scale);
        for (let i = 0; i < out.rot.length / 3; i++) bones[i].rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]);
        bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
        // totéž co UltraFigure.grasp
        grips.forEach((g, i) => {
          const fingers = new THREE.Vector3(...g.fingers).normalize(), palm = new THREE.Vector3(...g.palm).normalize();
          const wrist = graspWrist(new THREE.Vector3(), rig.bones, i, g.at, fingers, palm, !!g.ends);
          reachArm(rig.bones, i, wrist, aimHand(new THREE.Quaternion(), rig.bones, i, fingers, palm), 1, g.elbow);
          curlHand(rig.bones, i, g.curl, 1, g.ends);
          root.updateMatrixWorld(true);
          slip[i] = rig.bones[ultraBone(i ? 'R_HAND' : 'L_HAND')].getWorldPosition(v).distanceTo(wrist);
        });
        root.updateMatrixWorld(true); rig.skeleton.update(); mesh.bind(rig.skeleton, new THREE.Matrix4());
        if (!step) for (const shin of [BONE.L_SHIN, BONE.R_SHIN]) {
          // Nad kolenem musí zbýt místo na nohavici i u nejvyššího vodáka.
          const knee = bones[shin].getWorldPosition(v).y;
          expect((knee + 0.05 * d.height) * scale).toBeLessThan(0.24);
        }
        const chest = bones[BONE.CHEST].matrixWorld.clone().invert();
        for (const i of [0, 1]) {
          const elbow = bones[i ? BONE.R_FOREARM : BONE.L_FOREARM].getWorldPosition(new THREE.Vector3());
          const wrist = rig.bones[ultraBone(i ? 'R_HAND' : 'L_HAND')].getWorldPosition(new THREE.Vector3());
          for (let j = 0; j <= 4; j++) {
            v.copy(elbow).lerp(wrist, j / 4).applyMatrix4(chest);
            v.y += d.chestY - d.hipY;
            near = Math.min(near, trunkGap(trunk, v));
          }
        }
        if (scale !== 1 || step % 9) continue;
        axis.set(...held.grips[0]).sub(v.set(...held.grips[1])).normalize();
        for (const i of [0, 1]) {
          // řez kolmý k žerdi: x od zápěstí k prstům, y od hřbetu pod žerď
          const at = new THREE.Vector3(...held.grips[i]), down = w.set(...grips[i].palm), front = u.crossVectors(down, axis).normalize();
          if (front.dot(new THREE.Vector3(...grips[i].fingers)) < 0) front.negate();
          let ahead = Infinity, below = Infinity, palmLow = -Infinity;
          for (const [q, part] of verts[i]) {
            mesh.applyBoneTransform(q, v.fromBufferAttribute(p, q)); v.sub(at);
            if (Math.abs(v.dot(axis)) > 0.045) continue;
            const x = v.dot(front), y = v.dot(down), r = Math.hypot(x, y), angle = Math.atan2(y, x) * 180 / Math.PI;
            if (!part) palmLow = Math.max(palmLow, y);
            else if (Math.abs(angle) < 30) ahead = Math.min(ahead, r);
            else if (angle > 50 && angle < 130) below = Math.min(below, r);
          }
          const text = `krok ${step}, ruka ${i}: vpředu ${(ahead * 1000).toFixed(0)}, pod žerdí ${(below * 1000).toFixed(0)}, dlaň ${(palmLow * 1000).toFixed(0)} mm, skluz ${(slip[i] * 1000).toFixed(0)}`;
          // těsně u ramene se paže nejmenších postav víc nesloží a dlaň po žerdi kousek sklouzne
          expect(slip[i], text).toBeLessThan(0.02);
          if (slip[i] > 0.003) { slipped++; continue; }
          // prsty jsou před žerdí i pod ní na dotek (poloměr 16 mm), dlaň leží nad její osou
          expect(ahead, text).toBeLessThan(0.022);
          expect(below, text).toBeLessThan(0.028);
          expect(palmLow, text).toBeLessThan(0.002);
        }
      }
    }
    // Tloušťka vesty 34 mm a prostor pro rukáv u zápěstí.
    expect(near).toBeGreaterThan(0.06);
    expect(slipped).toBeLessThanOrEqual(1);
  }, 30_000);
});
