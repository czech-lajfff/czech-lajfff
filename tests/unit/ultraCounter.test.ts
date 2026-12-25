import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { marketPeople } from '../../src/city/ultra/marketPeople';
import { BODIES } from '../../src/people/archetypes';
import { PeopleSlots } from '../../src/people/peopleSlots';
import { COUNTER_CYCLE, counterBeat, CounterWork, type CounterItem, type CounterSpot } from '../../src/people/ultra/ultraCounter';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { BONE, idlePose, newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';

const spot = (serve: boolean): CounterSpot => ({ top: 0.98, edge: 0.21, item: 'mug', home: [-0.22, 0.42], place: [-0.32, 0.64], lift: 0.2, serve });
/** stánek na tržišti: nižší pult a volno jen 0,05–0,45 m po pravé ruce prodavače */
const stall = (item: CounterItem): CounterSpot => ({ top: 0.945, edge: 0.21, item, home: [-0.17, 0.4], place: [-0.33, 0.6], lift: 0.2, serve: true });
const rest = (id: string): number[][] => {
  const b = readFileSync(`public/people-ultra/${id}.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
};

describe('prodavač u pultu', () => {
  it('průběh je plynulý, začíná i končí s rukama na pultu a zbožím doma', () => {
    for (const serve of [true, false]) {
      let last = counterBeat(0, serve);
      expect(last).toEqual(counterBeat(COUNTER_CYCLE, serve));
      expect(last).toMatchObject({ grip: 0, way: 0, offer: 0, held: false });
      for (let t = 0; t <= COUNTER_CYCLE; t += 0.05) {
        const b = counterBeat(t, serve);
        for (const k of ['grip', 'way', 'raise', 'offer', 'lean'] as const) expect(Math.abs(b[k] - last[k])).toBeLessThan(0.12);
        // zboží se hýbe jen v ruce
        if (b.way !== last.way || b.raise !== last.raise) { expect(b.held).toBe(true); expect(b.grip).toBeGreaterThan(0.9); }
        last = b;
      }
    }
    expect(counterBeat(6.5, false).grip).toBe(0);
  });

  it('ruce všech dospělých těl dosáhnou na pult i na zboží a nic neprojde deskou', () => {
    BODIES.forEach((b, body) => {
      if (b.kind === 'child') return;
      const dims = bodyDims(body), k = 1;
      for (const at of [spot(true), spot(false), stall('fruit'), stall('bouquet'), stall('toy')]) {
        const { serve, top } = at, work = new CounterWork(at, 0), bones = makeBones(dims), rig = extendSkeleton(bones, rest(b.id)), root = new THREE.Group(), out = newPose(), v = new THREE.Vector3();
        root.add(bones[0], work.item);
        for (const i of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) bones[i].rotation.order = 'YXZ';
        for (let t = 0; t < COUNTER_CYCLE + 1; t += 0.1) {
          idlePose(dims, t, out);
          work.lean(0.1, true, out);
          bones.forEach((o, i) => o.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
          bones[0].position.set(0, dims.hipY + out.pelvisY, out.pelvisZ);
          work.reach(rig.bones, k);
          root.updateMatrixWorld(true);
          expect(work.item.position.y).toBeGreaterThanOrEqual(top);
          if (t < 1) continue;
          const beat = counterBeat((t + 0.1) % COUNTER_CYCLE, serve);
          for (const h of ['L_HAND', 'R_HAND'] as const) {
            const p = rig.bones[ultraBone(h)].getWorldPosition(v);
            expect(p.y, `${b.id} ${at.item} ${h} ${t}`).toBeGreaterThan(top + 0.005);
            expect(p.y).toBeLessThan(1.35);
            expect(p.z).toBeGreaterThan(0.2);
          }
          if (beat.held) expect(rig.bones[ultraBone('R_FINGERS')].getWorldPosition(v).distanceTo(v.clone().setFromMatrixPosition(work.item.matrixWorld)), `${b.id} ${at.item} ${t}`).toBeLessThan(0.16);
        }
        work.dispose(); rig.dispose();
      }
    });
  });

  it('zboží stojí na pultu a vejde se na volné místo ve stánku', () => {
    for (const item of ['fruit', 'bouquet', 'toy'] as const) {
      const at = stall(item), work = new CounterWork(at, 0), g = work.item.geometry;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(Math.abs(min.y), item).toBeLessThan(0.002);
      expect(max.y).toBeLessThan(0.3);
      for (const [x, z] of [at.home, at.place]) { expect(x + max.x, item).toBeLessThan(-0.05); expect(x + min.x, item).toBeGreaterThan(-0.45); expect(z + min.z, item).toBeGreaterThan(at.edge); }
      expect(g.getAttribute('position').count).toBeLessThan(2500);
      work.dispose();
    }
  });

  it('místo u pultu zmizí s postavou a prodavač se vejde za pult', () => {
    const s = new PeopleSlots(4);
    s.add(1, 0, 1); s.counters.set(1, spot(false)); s.remove(1);
    expect(s.counters.size).toBe(0);
    const sellers = marketPeople(Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, heading: 0, length: 2.5, width: 3.6, bottom: 0, top: 3.3 })), 1, 0).filter((p) => p.seller);
    for (const p of sellers) { expect(p.z).toBeLessThan(0.55); expect(Math.abs(p.x)).toBeLessThan(0.5); expect(p.state).toBe(0); }
  });
});
