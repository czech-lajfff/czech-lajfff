import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES } from '../../src/people/archetypes';
import { PART } from '../../src/people/rig';
import { Avatar } from '../../src/player/Avatar';
import { BONE, BONE_COUNT, type RideRig } from '../../src/player/avatarPose';
import { acquireAvatarGeometry, releaseAvatarGeometry } from '../../src/player/avatarRig';
import type { HandGrip } from '../../src/player/crewPose';
import { curlHand, HAND_BONES, wristOf } from '../../src/player/simpleHand';
import type { SnackItem } from '../../src/player/snackPose';
import { advanceStroke, type StrokeState } from '../../src/vehicles/paddleCraftLogic';
import { SupPaddle } from '../../src/vehicles/supPaddle';

const adults = BODIES.map((b, i) => ({ id: b.id, i, kind: b.kind })).filter((b) => b.kind !== 'child');
const first = (body: number) => ARCHETYPES.findIndex((a) => a.body === body);
const at = new THREE.Vector3(), turn = new THREE.Quaternion();

/** body jedné ruky ve světě: `finger` jen články prstů, `thumb` jen palec */
function hand(a: Avatar, side: 0 | 1, piece: 'finger' | 'thumb' | 'all'): THREE.Vector3[] {
  a.root.updateMatrixWorld(true);
  const g = a.mesh.geometry, si = g.attributes.skinIndex, base = BONE_COUNT + side * HAND_BONES, out: THREE.Vector3[] = [];
  for (let i = 0; i < si.count; i++) {
    const b = si.getX(i) - base;
    if (b < 0 || b >= HAND_BONES || (piece === 'finger' && b !== 1 && b !== 2) || (piece === 'thumb' && b !== 3)) continue;
    out.push(a.mesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(g.attributes.position, i)).applyMatrix4(a.mesh.matrixWorld));
  }
  return out;
}
const hold = (a: Avatar, item: SnackItem | null, bite: number, speed = 0) => { a.setSnack(item && { item, bite }); for (let i = 0; i < 40; i++) a.animate(1 / 30, speed); };

describe('ruka jednoduché postavy hráče', () => {
  it('přidá na každou ruku nejvýš 60 trojúhelníků a drží ji jen její kosti; bez rukou stačí základní kostra', () => {
    for (let arch = 0; arch < ARCHETYPES.length; arch++) {
      const plain = acquireAvatarGeometry(arch, undefined, undefined, false), full = acquireAvatarGeometry(arch);
      expect(full.index!.count - plain.index!.count, ARCHETYPES[arch].id).toBeLessThanOrEqual(3 * 120);
      expect(Math.max(...plain.attributes.skinIndex.array)).toBeLessThan(BONE_COUNT);
      expect(Math.max(...full.attributes.skinIndex.array)).toBe(BONE_COUNT + 2 * HAND_BONES - 1);
      releaseAvatarGeometry(arch, undefined, undefined, false); releaseAvatarGeometry(arch);
    }
  });

  it('rukavice služebního oděvu má i ruka s prsty', () => {
    const g = acquireAvatarGeometry(first(0), undefined, 'firefighter'), { skinIndex, aPart } = g.attributes;
    for (let i = 0; i < skinIndex.count; i++) if (skinIndex.getX(i) >= BONE_COUNT) expect(aPart.getX(i)).toBe(PART.DETAIL);
    releaseAvatarGeometry(first(0), undefined, 'firefighter');
  });

  it.each(adults)('prsty i palec obejmou kelímek z obou stran a nic z ruky neční do nápoje: $id', ({ i }) => {
    const a = new Avatar({ arch: first(i) });
    for (const item of ['mug', 'cup'] as const) for (const bite of [0, 1]) {
      hold(a, item, bite);
      const r = item === 'mug' ? 0.034 : 0.04, name = `${item} ${bite}`;
      expect(a.snackAt(at, turn), name).toBe(true);
      const inv = turn.clone().invert(), local = (piece: 'finger' | 'thumb') => hand(a, 1, piece).map((v) => v.sub(at).applyQuaternion(inv));
      const angles = (p: THREE.Vector3[]) => p.map((v) => Math.atan2(v.z, v.x));
      // úhel na obvodu kelímku mezi kořenem dlaně a špičkami prstů
      const far = local('finger'), thumb = local('thumb');
      for (const [part, list] of [['prsty', far], ['palec', thumb]] as const) {
        const near = Math.min(...list.map((v) => Math.hypot(v.x, v.z)));
        expect(near, `${name} ${part}`).toBeGreaterThan(r - 0.022); expect(near, `${name} ${part}`).toBeLessThan(r + 0.015);
      }
      const spread = Math.max(...angles(far).flatMap((p) => angles(thumb).map((q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q))))));
      expect(spread, name).toBeGreaterThan(2);
    }
    a.dispose();
  });

  it.each(adults)('při pití ruka nezakryje oči: $id', ({ i }) => {
    const a = new Avatar({ arch: first(i) }), eyes = a.dims.chinY + (a.dims.height - a.dims.chinY) * 0.5;
    for (const item of ['mug', 'cup', 'trdelnik', 'tray'] as const) {
      hold(a, item, 1);
      expect(Math.max(...hand(a, 1, 'all').map((v) => v.y)), item).toBeLessThan(eyes);
    }
    a.dispose();
  });

  it('síť ruky je tam, kde její kosti: špička prstů i palce sedí na místě, podle kterého se počítá úchop', () => {
    for (const { i, id } of adults) {
      const a = new Avatar({ arch: first(i) }), d = a.dims, bones = a.mesh.skeleton.bones;
      for (const item of [null, 'mug', 'tray'] as const) {
        hold(a, item, 1); a.root.updateMatrixWorld(true);
        for (const side of [0, 1] as const) for (const [piece, bone, reach] of [['finger', 2, 0.24], ['thumb', 3, 0.4]] as const) {
          const l = d.handLen * reach, tip = bones[BONE_COUNT + side * HAND_BONES + bone].localToWorld(new THREE.Vector3((side ? -1 : 1) * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0));
          expect(Math.min(...hand(a, side, piece).map((v) => v.distanceTo(tip))), `${id} ${item} ${side} ${piece}`).toBeLessThan(0.02 * a.root.scale.y);
        }
      }
      a.dispose();
    }
  });

  it('sevření nad pěst ruku nepřetočí', () => {
    const bones = [0, 1].map(() => Array.from({ length: 2 * HAND_BONES }, () => new THREE.Bone()));
    curlHand(bones[0], 1, 0.1, 1); curlHand(bones[1], 1, 0.1, 1.8);
    bones[0].forEach((b, i) => expect(b.quaternion.angleTo(bones[1][i].quaternion)).toBeLessThan(1e-6));
  });

  it('volná ruka má prsty lehce pokrčené a po odložení věci se do ní vrátí plynule', () => {
    const a = new Avatar({ arch: first(0) }), free = new Avatar({ arch: first(0) });
    const tip = (b: Avatar) => { b.root.updateMatrixWorld(true); return b.pinchAt(1, new THREE.Vector3()); };
    hold(a, 'mug', 0); hold(free, null, 0);
    a.setSnack(null);
    let last = tip(a);
    for (let k = 0; k < 60; k++) { a.animate(1 / 60, 0); free.animate(1 / 60, 0); const now = tip(a); expect(now.distanceTo(last)).toBeLessThan(0.07); last = now; }
    // vůči předloktí: každá postava se v klidu pohupuje po svém
    const own = (b: Avatar) => b.bones[BONE.R_FOREARM].worldToLocal(tip(b));
    expect(own(a).distanceTo(own(free))).toBeLessThan(0.001);
    free.dispose();
    a.dispose();
  });

  it('žerď drží v pěsti na kolotoči i na paddleboardu: střed ruky leží na úchopu a prsty ji obejmou', () => {
    for (const { i } of adults) for (const state of ['horse', 'paddleboard', 'paddleboardKneel'] as const) {
      // starší paní na pádlo při výměně stran nedosáhne
      if (state !== 'horse' && !['man', 'woman'].includes(BODIES[i].id)) continue;
      const a = new Avatar({ arch: first(i) }), sup = new SupPaddle(), held = a as unknown as { grips: HandGrip[] }, scale = a.root.scale.x;
      let stroke: StrokeState = { phase: 0, count: 0, side: -1, active: false };
      for (let f = 0; f < 600; f++) {
        if (state !== 'horse') { stroke = advanceStroke(stroke, 1 / 60, f > 30, 'paddleboard'); sup.update(1 / 60, stroke, state === 'paddleboardKneel'); }
        a.animate(1 / 60, 0, state, state === 'horse' ? undefined : { sup: sup.grip() } as RideRig, 0.3);
        if (f < 60 || f % 5) continue;
        a.root.updateMatrixWorld(true);
        held.grips.forEach((g, side) => {
          const pole = a.root.localToWorld(new THREE.Vector3(...g.at)), palm = a.palmAt(side, new THREE.Vector3()), name = `${state} ${i} ${side} ${f}`;
          // osa ruky je o polovinu její tloušťky vedle žerdi; vkleče na chvíli nestačí délka paže
          expect(palm.distanceTo(pole), name).toBeLessThan((state === 'paddleboardKneel' ? 0.06 : 0.03) * scale);
          // prsty žerď obejmou: sahají za ni
          const along = new THREE.Vector3(...g.fingers).normalize(), n = new THREE.Vector3(...g.palm);
          n.addScaledVector(along, -n.dot(along)).normalize().transformDirection(a.root.matrixWorld);
          if (state === 'horse') expect(Math.max(...hand(a, side as 0 | 1, 'finger').map((v) => v.sub(palm).dot(n))), name).toBeGreaterThan(0.03 * scale);
        });
      }
      a.dispose();
    }
  });

  it('přechod mezi stojem, klekem a břehem nemá skok v natočení ani v poloze ruky', () => {
    const paths = [['paddleboard', 'paddleboardKneel'], ['paddleboardKneel', 'paddleboard'], ['paddleboardKneel', 'ground'], ['ground', 'paddleboardKneel'], ['paddleboard', 'ground'], ['ground', 'paddleboard'], ['ground', 'horse'], ['horse', 'ground']] as const, bad: string[] = [];
    for (const { i } of adults) for (const [from, to] of paths) for (let start = 40; start < 240; start += 10) {
      const a = new Avatar({ arch: first(i) }), sup = new SupPaddle(), scale = a.root.scale.x, turn = [0, 1].map(() => new THREE.Quaternion()), at = [0, 1].map(() => new THREE.Vector3()), q = new THREE.Quaternion(), p = new THREE.Vector3();
      let stroke: StrokeState = { phase: 0, count: 0, side: -1, active: false }, most = 0, far = 0;
      for (let f = 0; f < start + 70; f++) {
        const state = f < start ? from : to;
        stroke = advanceStroke(stroke, 1 / 60, true, 'paddleboard'); sup.update(1 / 60, stroke, state === 'paddleboardKneel');
        a.animate(1 / 60, 0, state, state.startsWith('paddle') ? { sup: sup.grip() } as RideRig : undefined);
        a.root.updateMatrixWorld(true);
        for (const side of [0, 1]) {
          wristOf((a as unknown as { handBones: THREE.Bone[] }).handBones, side).getWorldQuaternion(q); a.palmAt(side, p);
          if (f >= start) { most = Math.max(most, q.angleTo(turn[side])); far = Math.max(far, p.distanceTo(at[side]) / scale); }
          turn[side].copy(q); at[side].copy(p);
        }
      }
      // starší paní na pádlo při výměně stran nedosáhne a ruka se k němu na chvíli natahuje rychleji
      if (most > (BODIES[i].id === 'senior-woman' ? 0.75 : 0.6) || far > 0.32) bad.push(`${BODIES[i].id} ${from}→${to} ${start}: ${most.toFixed(2)} rad, ${(far * 100).toFixed(1)} cm`);
      a.dispose();
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it('žerď mimo dosah ruka pustí a po přiblížení ji zase sevře', () => {
    const a = new Avatar({ arch: first(BODIES.findIndex((b) => b.id === 'senior-woman')) }), sup = new SupPaddle(), curls = (a as unknown as { curls: number[] }).curls;
    let stroke: StrokeState = { phase: 0, count: 0, side: -1, active: false }, open = 9, shut = 0, last: number[] | null = null, step = 0;
    for (let f = 0; f < 900; f++) {
      stroke = advanceStroke(stroke, 1 / 60, true, 'paddleboard'); sup.update(1 / 60, stroke, false);
      a.animate(1 / 60, 0, 'paddleboard', { sup: sup.grip() } as RideRig);
      if (f < 60) continue;
      open = Math.min(open, ...curls); shut = Math.max(shut, ...curls);
      if (last) step = Math.max(step, ...curls.map((c, k) => Math.abs(c - last![k])));
      last = [...curls];
    }
    expect(open).toBeLessThan(0.6); expect(shut).toBeGreaterThan(0.9); expect(step).toBeLessThan(0.2);
    a.dispose();
  });

  it('náčiní kreslené v ose předloktí zůstává v dlani: proudnice, nosítka, vesla, řidičky padáku', () => {
    for (const state of ['hose', 'push', 'tool', 'rowboat', 'canopy', 'bmx'] as const) {
      const a = new Avatar({ arch: first(0) });
      const apart = () => { a.root.updateMatrixWorld(true); return a.palmPoint(0, new THREE.Vector3()).distanceTo(a.palmAt(0, new THREE.Vector3())); };
      for (let k = 0; k < 30; k++) a.animate(1 / 30, 0, state);
      expect(apart(), state).toBeLessThan(1e-4);
      // ani při návratu do stoje se zápěstí nesmí na chvíli stočit k odloženému nářadí
      for (let k = 0; k < 30; k++) { a.animate(1 / 30, 0); expect(apart(), state).toBeLessThan(1e-4); }
      a.dispose();
    }
  });
});
