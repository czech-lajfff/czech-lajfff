import { preparedTest } from '../lib/preparedTest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { STATE } from '../../src/people/rig';
import { pedPose } from '../../src/people/ultra/ultraPedPose';
import { extendSkeleton, ultraBone } from '../../src/people/ultra/ultraRig';
import { holdOn, metroGrip } from '../../src/people/ultra/ultraRiders';
import { newPose } from '../../src/player/avatarPose';
import { bodyDims, makeBones } from '../../src/player/avatarRig';
import { coachStands } from '../../src/vehicles/ultra/coach';
import { coachPlaces, gripTurned } from '../../src/vehicles/ultra/coachGrip';
import { COACHES } from '../../src/vehicles/ultra/coachTypes';
import { METRO_GRIPS, metroSpots } from '../../src/vehicles/ultra/metroCar';
import { gripAfterTurn, METRO_RAIL, poleGrip, type StandGrip } from '../../src/vehicles/ultra/standGrip';

const rest = (id: string): number[][] => { const b = readFileSync(`public/people-ultra/${id}.glb`); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones; };
/** kostra stojícího, který se drží `grip`, a ruka, kterou se drží; null = nedosáhne */
function pose(body: number, grip: StandGrip): { bones: THREE.Bone[]; hand: 'L' | 'R' } | null {
  const d = bodyDims(body), bones = extendSkeleton(makeBones(d), rest(BODIES[body].id)).bones, out = newPose();
  pedPose(d, body, { state: STATE.STAND, prev: STATE.STAND, blend: 1, phase: 0, amp: 0, hold: 0, cycle: 1.4, time: 0 }, out);
  bones.slice(0, out.rot.length / 3).forEach((b, i) => b.rotation.set(out.rot[i * 3], out.rot[i * 3 + 1], out.rot[i * 3 + 2]));
  bones[0].position.set(0, d.hipY + out.pelvisY, out.pelvisZ);
  if (!holdOn(bones, d, 1, grip)) return null;
  bones[0].updateMatrixWorld(true);
  const far = (h: 'L' | 'R') => { const p = bones[ultraBone(`${h}_FINGERS`)].getWorldPosition(new THREE.Vector3()); return Math.hypot(p.x - grip.x, p.z - grip.z); };
  return { bones, hand: far('L') <= far('R') ? 'L' : 'R' };
}
/** vzdálenost prstů držící ruky od tyče nebo madla; null = nedosáhne */
function grab(body: number, grip: StandGrip): number | null {
  const bones = pose(body, grip)?.bones;
  if (!bones) return null;
  return Math.min(...(['L_FINGERS', 'R_FINGERS'] as const).map((n) => {
    const p = bones[ultraBone(n)].getWorldPosition(new THREE.Vector3()), x = p.x - grip.x, z = p.z - grip.z;
    if (!grip.bar) return Math.hypot(x, z);
    return Math.hypot(x * grip.bar[1] - z * grip.bar[0], p.y - grip.y!);
  }));
}

describe('stojící ve voze se drží', () => {
  const adults = BODIES.map((b, i) => [b.id, i, b.kind] as const).filter(([, , kind]) => kind !== 'child');
  it('madlo metra je tam, kde visí držadla', () => { for (const g of METRO_GRIPS) expect(Math.abs(g.x)).toBe(METRO_RAIL.x); });
  it('v metru má každé místo tyč nebo madlo a dospělý na ně prsty dosáhne', () => {
    const { stands, poles } = metroSpots();
    let held = 0, all = 0;
    for (const p of stands) {
      const grip = metroGrip(poles, p.x, p.z, p.heading);
      expect(grip, `${p.x} ${p.z}`).not.toBeNull();
      for (const [id, body] of adults) { all++; const gap = grab(body, grip!); if (gap === null) continue; held++; expect(gap, `${id} ${p.x} ${p.z}`).toBeLessThan(0.06); }
    }
    expect(held / all).toBeGreaterThan(0.6);
  });
  it.each(Object.keys(COACHES))('%s – většina má čeho držet a nestojí na sobě', key => {
    const places = coachPlaces(COACHES[key]);
    let held = 0, all = 0;
    for (const p of places) {
      for (const o of places) if (o !== p) expect(Math.hypot(o.x - p.x, o.z - p.z), `${key} ${p.x} ${p.z}`).toBeGreaterThan(0.45);
      for (const [id, body] of adults) {
        all++;
        const gap = p.grip && grab(body, p.grip);
        if (gap === null) continue;
        held++; expect(gap, `${key} ${id} ${p.x} ${p.z}`).toBeLessThan(0.06);
      }
    }
    if (all) expect(held / all, key).toBeGreaterThan(COACHES[key].w > 2.7 ? 0.55 : 0.65);
  });
  it('kdo má madlo, tyč nebo opěradlo u sebe, ten na ně dosáhne, i menší žena', () => {
    const small = BODIES.findIndex((b) => b.id === 'senior-woman'), man = BODIES.findIndex((b) => b.id === 'man'), high: string[] = [];
    for (const key of Object.keys(COACHES)) for (const { grip, x, z } of coachPlaces(COACHES[key])) {
      if (!grip) continue;
      expect(grab(man, grip), `${key} ${x} ${z}`).not.toBeNull();
      if (grab(small, grip) === null) high.push(key);
    }
    // v těchto vozech má jedno místo k stání jen madlo nebo držadlo ve výšce přes 1,9 m
    expect(high.sort()).toEqual(['bus-0', 'historicMotor-0', 'historicTrailer-0', 'modern-2']);
  });
  it('místa k stání ve voze zůstala, nikdo se neposunul o víc než krok', () => {
    for (const key of Object.keys(COACHES)) {
      const places = coachPlaces(COACHES[key]), stands = coachStands(COACHES[key]);
      expect(places.length).toBe(stands.length);
      places.forEach((p, i) => expect(Math.hypot(p.x - stands[i].x, p.z - stands[i].z)).toBeLessThan(0.31));
    }
  });
  it('dítě na madlo pod stropem nedosáhne a nenatahuje se', () => { expect(grab(BODIES.findIndex((b) => b.kind === 'child'), { x: 0.2, z: 0, y: METRO_RAIL.y, bar: [0, 1] })).toBeNull(); });
  it('kdo se při kontrole otočí k revizorovi, drží se téže tyče, nebo ji za zády pustí', () => {
    const pole = [{ x: 0.3, z: 0.25 }], grip = poleGrip(pole, 0, 0, 0.4)!, after = gripAfterTurn(grip, 0.5)!, direct = poleGrip(pole, 0, 0, 0.9)!;
    expect(after.x).toBeCloseTo(direct.x); expect(after.z).toBeCloseTo(direct.z);
    expect(gripAfterTurn(grip, Math.PI)).toBeNull();
    const rail = gripAfterTurn({ x: 0.2, z: 0, y: METRO_RAIL.y, bar: [0, 1] }, Math.PI / 2)!;
    expect(rail.x).toBeCloseTo(0); expect(rail.z).toBeCloseTo(0.2); expect(Math.abs(rail.bar![0])).toBeCloseTo(1);
  });
  preparedTest('ruka na tyči u dveří nesahá na označovač ani na tlačítko', 1, function* () {
    let boxes = 0;
    const keys = Object.keys(COACHES);
    for (const [i, key] of keys.entries()) {
      if (i === Math.floor(keys.length / 2)) yield;
      for (const p of coachPlaces(COACHES[key])) {
        if (!p.grip?.box) continue;
        for (const [id, body] of [...BODIES.entries()].map(([i, b]) => [b.id, i] as const)) {
          const { bones, hand } = pose(body, p.grip)!, at = `${key} ${id} ${p.x} ${p.z}`;
          boxes++;
          for (const n of [`${hand}_HAND`, `${hand}_FINGERS`] as const) {
            const y = bones[ultraBone(n)].getWorldPosition(new THREE.Vector3()).y;
            expect(Math.max(p.grip.box[0] - y, y - p.grip.box[1]), `${at} ${n}`).toBeGreaterThan(0.025);
          }
        }
      }
    }
    expect(boxes).toBeGreaterThan(100);
  });
  it('kdo při kontrole tyč za zády pustí, za jízdy se chytí jinde, v zastávce stojí volně', () => {
    let lost = 0, found = 0;
    for (const key of Object.keys(COACHES)) for (const p of coachPlaces(COACHES[key])) for (const by of [1.2, 2.2, Math.PI, -2.2, -1.2]) {
      const stop = gripTurned(COACHES[key], p, by, false), ride = gripTurned(COACHES[key], p, by, true);
      if (stop) { expect(ride).toEqual(stop); continue; }
      if (p.grip) { lost++; if (ride) found++; }
      if (ride && !ride.bar) expect(ride.z).toBeGreaterThanOrEqual(-0.05);
    }
    // zbytek nemá v dosahu nic jiného; madla, na která nedosáhne ani největší muž, se nepočítají
    // podíl za celý vozový park: po sloučení tří moderních typů do jednoho váží víc autobusy a vlaky
    expect(found / lost).toBeGreaterThan(0.3);
  });
});
