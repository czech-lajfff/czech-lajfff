// Kufr táhne chodec za držadlo: nesmí jet vedle něj, viset nad zemí ani mu projíždět nohama.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { ARCHETYPES, BODIES, PIVOTS } from '../../src/people/archetypes';
import { generatePerson } from '../../src/people/generator';
import { JOINT, JOINT_STRIDE, STATE, poseVertexState } from '../../src/people/rig';

const looks = Array.from({ length: 4000 }, (_, i) => generatePerson(i + 1, { temp: 12, month: 5 }))
  .filter((l, i, all) => BODIES[l.body].kind !== 'child' && all.findIndex((o) => o.body === l.body) === i);

describe('kufr chodce', () => {
  it('za chůze i vestoje je držadlo v dlani, kolečka na zemi a nohy mimo', () => {
    expect(looks.length).toBeGreaterThan(4);
    for (const look of looks) for (const [state, heading] of [[STATE.WALK, 0], [STATE.WALK, 2.1], [STATE.WAIT, -1]] as const) {
      const people = new PeopleRenderer({ capacity: 2 }), view = new PedRender(people, 1);
      const ped = { seed: 3, x: 5, y: 2, z: -7, h: heading, state, luggage: true, look, umbrellaColor: 0, umbrella: false, amp: 1, phase: 0, draw: null } as unknown as PedPose;
      const hand = new THREE.Vector3(), handle = new THREE.Vector3(), m = new THREE.Matrix4(), inv = new THREE.Matrix4(), p = new THREE.Vector3();
      view.write([ped], false, 0.05, { x: 5, y: 3, z: -3 });
      const id = ped.draw!.id, g = view.luggage.geometry;
      for (let k = 0; k < 8; k++) {
        ped.draw!.phase = (k * Math.PI) / 4;
        view.write([ped], false, 0.05, { x: 5, y: 3, z: -3 });
        view.luggage.getMatrixAt(0, m);
        handle.set(0, 0.885, 0).applyMatrix4(m);
        people.posedHandPoint(id, hand, true);
        expect(handle.distanceTo(hand), `tělo ${look.body} stav ${state}: držadlo od dlaně`).toBeLessThan(0.11);
        let low = Infinity;
        const at = g.attributes.position;
        for (let v = 0; v < at.count; v++) low = Math.min(low, p.fromBufferAttribute(at, v).applyMatrix4(m).y);
        expect(Math.abs(low - ped.y), `tělo ${look.body}: kolečka na zemi`).toBeLessThan(0.035);
        // kotníky a kolena obou nohou zůstávají vně skříně kufru
        inv.copy(m).invert();
        const b = ARCHETYPES[look.arch].body;
        for (const joint of [JOINT.L_SHIN, JOINT.R_SHIN]) for (const y of [0.1, 0.3, 0.45]) {
          const side = joint === JOINT.L_SHIN ? 1 : -1, q = [side * 0.09, y, 0], n = [0, 1, 0];
          poseVertexState(PIVOTS, b * JOINT_STRIDE + joint, state, state, 1, ped.draw!.phase, state === STATE.WALK ? 1 : 0, q, n);
          const c = Math.cos(heading), s = Math.sin(heading), k2 = look.scale;
          p.set(ped.x + (c * q[0] + s * q[2]) * k2, ped.y + q[1] * k2, ped.z + (-s * q[0] + c * q[2]) * k2).applyMatrix4(inv);
          expect(Math.abs(p.x) < 0.19 && p.y > 0.07 && p.y < 0.6 && Math.abs(p.z) < 0.12, `tělo ${look.body} fáze ${k}: noha v kufru`).toBe(false);
        }
      }
    }
  });
});

describe('chodec na schodech', () => {
  it('dělá kratší krok, takže boty nejsou daleko od středu těla', () => {
    const reach = (stairs: boolean) => {
      const people = new PeopleRenderer({ capacity: 2 }), view = new PedRender(people, 1);
      const ped = { seed: 3, x: 0, y: 0, z: 0, h: 0, state: STATE.WALK, look: looks[0], umbrellaColor: 0, umbrella: false, draw: null, path: { src: { road: { t: stairs ? 'steps' : 'footway' } } } } as unknown as PedPose & { z: number };
      const foot = new THREE.Vector3(); let far = 0;
      for (let i = 0; i < 200; i++) {
        ped.z += 0.02;
        view.write([ped], false, 0.02, { x: 0, y: 2, z: ped.z + 4 });
        people.posePoint(ped.draw!.id, JOINT.L_SHIN, [0.09, 0.05, 0], foot);
        far = Math.max(far, Math.abs(foot.z - ped.z));
      }
      return far;
    };
    expect(reach(true)).toBeLessThan(reach(false) * 0.7);
  });
});
