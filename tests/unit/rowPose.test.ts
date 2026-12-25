import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { extendSkeleton } from '../../src/people/ultra/ultraRig';
import { UltraFigure } from '../../src/people/ultra/UltraFigure';
import { BONE } from '../../src/player/avatarPose';
import { Avatar } from '../../src/player/Avatar';
import { rowboatModel } from '../../src/vehicles/models';
import { OAR, Oars, ROWER_Z } from '../../src/vehicles/oars';
import { advanceStroke, ROWBOAT_SEAT_Y, strokePower, type StrokeState } from '../../src/vehicles/paddleCraftLogic';

const v = new THREE.Vector3(), PHASES = Array.from({ length: 24 }, (_, i) => i / 24);
const restBones = (id: string): number[][] => {
  const b = readFileSync(`public/people-ultra/${id}.glb`);
  return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))).asset.extras.bones;
};

/** loď s veslařem usazeným stejně jako ve Vehicles, vesla i postava v dané fázi */
function crew(scale: number, side: -1 | 0 | 1, body = 0) {
  const model = rowboatModel('#8b6848'), oars = new Oars(), avatar = new Avatar({ scale, arch: body }), d = avatar.dims;
  avatar.root.position.set(0, ROWBOAT_SEAT_Y, ROWER_Z); avatar.root.rotation.y = Math.PI;
  model.root.add(avatar.root);
  const figure = Object.assign(Object.create(UltraFigure.prototype) as object, { rig: extendSkeleton(avatar.bones, restBones(BODIES[0].id)) }) as unknown as UltraFigure;
  const reach = d.forearm + d.handLen / 2;
  return {
    avatar, model, oars,
    at(phase: number, active = true) {
      oars.update(Infinity, { phase, count: 0, side, active });
      model.oars!.forEach((oar, i) => oar.rotation.set(...oars.angles(i)));
      for (let i = 0; i < 30; i++) avatar.animate(0.05, 0, 'rowboat', { crank: null, crankR: 0, grip: null, oars }, active ? phase : -1);
      model.root.updateMatrixWorld(true);
    },
    handle: (i: number) => model.oars![i].localToWorld(new THREE.Vector3(i ? -OAR.in : OAR.in, OAR.rise, 0)),
    blade: (i: number) => model.oars![i].localToWorld(new THREE.Vector3(i ? OAR.out : -OAR.out, OAR.drop, 0)),
    simple: (i: number) => avatar.bones[i ? BONE.R_FOREARM : BONE.L_FOREARM].localToWorld(new THREE.Vector3((i ? -1 : 1) * Math.sin(d.armTilt) * reach, -Math.cos(d.armTilt) * reach, 0)),
    ultra(i: number) {
      figure.grasp((avatar as unknown as { grips: Parameters<UltraFigure['grasp']>[0] }).grips, 1);
      model.root.updateMatrixWorld(true);
      return figure.palm(i, new THREE.Vector3());
    },
  };
}

describe('veslař na pramičce', () => {
  it('obě dlaně drží rukojeti vesel uvnitř lodi po celý záběr i v klidu, v obou kvalitách', () => {
    for (const scale of [0.94, 1, 1.06]) for (const side of [0, 1, -1] as const) {
      const c = crew(scale, side);
      for (const phase of [...PHASES, -1]) {
        c.at(Math.max(0, phase), phase >= 0);
        const simple = [0, 1].map((i) => c.simple(i));
        for (const i of [0, 1]) for (const [kind, hand] of [['střední', simple[i]], ['Ultra', c.ultra(i)]] as const) {
          const name = `${kind}, postava ${scale}, zabírá ${side}, fáze ${phase.toFixed(2)}, ruka ${i}`;
          expect(hand.distanceTo(c.handle(i)), name).toBeLessThan(0.03);
          // bok lodi je 0,62 m od osy; ruka zůstává na své straně
          expect(Math.abs(hand.x), name).toBeLessThan(0.5);
          expect(hand.x * (i ? 1 : -1), name).toBeGreaterThan(0.04);
        }
      }
    }
  }, 30_000);

  it('v přímém záběru jde levá a pravá strana souměrně', () => {
    const c = crew(1, 0);
    for (const phase of PHASES) { c.at(phase); const [l, r] = [c.simple(0), c.simple(1)]; expect(l.distanceTo(v.set(-r.x, r.y, r.z))).toBeLessThan(0.01); }
  });

  it('list ve vodě jde od přídě k zádi a ruce přitahují k tělu', () => {
    const c = crew(1, 0), z = (phase: number) => { c.at(phase); return [c.blade(1).z, c.handle(1).z]; };
    const [bladeStart, handStart] = z(0.13), [bladeEnd, handEnd] = z(0.61);
    expect(bladeStart).toBeGreaterThan(bladeEnd + 1); expect(handEnd).toBeGreaterThan(handStart + 0.4);
    for (const phase of PHASES) if (strokePower(phase) > 0.05) { c.at(phase); expect(c.blade(1).y).toBeLessThan(-0.1); }
  });

  it('nasazení, puštění ani zatočení veslem neškubne', () => {
    const oars = new Oars(); let s: StrokeState = { phase: 0, count: 0, side: 0, active: false }, last = oars.state.map((o) => ({ ...o }));
    for (let i = 0; i < 600; i++) {
      s = advanceStroke(s, 1 / 60, i % 200 < 150, 'rowboat', i % 100 > 60 ? 1 : 0); oars.update(1 / 60, s);
      oars.state.forEach((o, k) => { expect(Math.abs(o.sweep - last[k].sweep)).toBeLessThan(0.1); expect(Math.abs(o.lift - last[k].lift)).toBeLessThan(0.08); });
      last = oars.state.map((o) => ({ ...o }));
    }
  });

  it('u břehu jede list nad dlažbou, na hluboké vodě se záběr nemění', () => {
    const c = crew(1, 0), free = new Oars();
    // břeh vpravo od lodi (veslo 0 na straně −x) stoupá od 1 m, vlevo je hloubka
    const bed = (x: number) => (x < -1 ? -0.55 + (-1 - x) * 0.6 : -2);
    let s: StrokeState = { phase: 0, count: 0, side: 0, active: false }, touched = 0;
    for (let i = 0; i < 400; i++) {
      s = advanceStroke(s, 1 / 60, true, 'rowboat', 0); c.oars.update(1 / 60, s, bed); free.update(1 / 60, s);
      expect(c.oars.state[1]).toEqual(free.state[1]);
      c.model.oars!.forEach((oar, k) => oar.rotation.set(...c.oars.angles(k))); c.model.root.updateMatrixWorld(true);
      const blade = c.blade(0);
      if (i > 30) expect(blade.y - bed(blade.x), `snímek ${i}`).toBeGreaterThan(0.03);
      if (c.oars.state[0].lift > free.state[0].lift + 0.05) touched++;
    }
    expect(touched).toBeGreaterThan(50);
  });
});
