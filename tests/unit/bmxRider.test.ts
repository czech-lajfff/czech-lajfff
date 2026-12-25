import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../../src/player/Avatar';
import { BmxMotion, BMX_STEP, type BmxInput, type BmxWorld } from '../../src/player/bmxMotion';
import { createBmxModel } from '../../src/player/bmxModel';
import { BMX_COAST, type BmxRide } from '../../src/player/bmxPose';
import { BMX_CRANK, BMX_CRANK_R, BMX_GRIP, BMX_PEDAL_TOP, BMX_WHEEL_R, bmxFootPitch, bmxPedal, bmxSteerPoint } from '../../src/player/bmxRig';

const flat: BmxWorld = { ground: () => ({ y: 0, water: false }), blocked: () => false, pumpTrack: () => false };
const neutral: BmxInput = { pedal: false, brake: false, steer: 0, jump: false, wheelie: false, pump: false };
const v = new THREE.Vector3();

/** postava v ustálené póze; body v metrech od počátku jezdce (na zemi pod středovou osou) */
function rider(scale: number, ride: BmxRide) {
  const avatar = new Avatar({ scale }), d = avatar.dims, l = d.forearm + d.handLen / 2;
  avatar.setBmx(ride);
  for (let i = 0; i < 40; i++) avatar.animate(0.05, 0, 'bmx');
  avatar.root.updateMatrixWorld(true);
  return {
    d, scale,
    hand: (side: number) => avatar.bones[side ? 7 : 5].localToWorld(new THREE.Vector3((side ? -1 : 1) * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0)),
    ball: (side: number) => avatar.bones[side ? 13 : 10].localToWorld(new THREE.Vector3(0, -d.ankleY, d.ballZ)),
    joint: (bone: number) => avatar.bones[bone].getWorldPosition(new THREE.Vector3()),
  };
}
const bend = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => Math.PI - a.clone().sub(b).angleTo(c.clone().sub(b));

describe('BMX: kolo a jezdec', () => {
  it('kola mají skutečných 20″, stojí na zemi a pedály jsou na klikách', () => {
    const { root, wheels, pedals, crank } = createBmxModel();
    crank.rotation.x = 1.1;
    root.updateMatrixWorld(true);
    for (const w of wheels) {
      const box = new THREE.Box3().setFromObject(w, true);
      expect(box.min.y).toBeCloseTo(0, 2);
      expect(box.max.y - box.min.y).toBeCloseTo(BMX_WHEEL_R * 2, 2);
    }
    pedals.forEach((pedal, side) => expect(pedal.getWorldPosition(v).distanceTo(new THREE.Vector3(...bmxPedal(1.1, side)))).toBeLessThan(1e-6));
  });

  it('dlaně drží gripy a bříška chodidel stojí na pedálech při šlapání, ve skoku i v zatáčce', () => {
    for (const scale of [0.93, 1, 1.08]) for (const [name, ride] of Object.entries({
      volně: BMX_COAST, zatáčka: { ...BMX_COAST, steer: 0.28 }, skok: { ...BMX_COAST, tuck: 1 }, sedí: { ...BMX_COAST, stand: 0 },
      ...Object.fromEntries([0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6].map((crank) => [`šlape ${crank}`, { ...BMX_COAST, crank, effort: 1 }])),
    })) {
      const r = rider(scale, ride);
      for (const side of [0, 1]) {
        const s = side ? -1 : 1, grip = bmxSteerPoint([s * BMX_GRIP[0], BMX_GRIP[1], BMX_GRIP[2]], ride.steer);
        expect(r.hand(side).distanceTo(v.set(grip[0], grip[1], grip[2] - BMX_CRANK[1])), `${name} ruka ${side} měřítko ${scale}`).toBeLessThan(0.02);
        const [x, y, z] = bmxPedal(ride.crank, side);
        expect(r.ball(side).distanceTo(v.set(x, y + BMX_PEDAL_TOP, z - BMX_CRANK[1])), `${name} noha ${side} měřítko ${scale}`).toBeLessThan(0.03);
      }
    }
  });

  it('jezdec stojí v pedálech s pokrčenými lokty i koleny, ve skoku víc než při jízdě', () => {
    const knees = [BMX_COAST, { ...BMX_COAST, tuck: 1 }].map((ride) => {
      const r = rider(1, ride), out: number[] = [];
      for (const side of [0, 1]) {
        expect(bend(r.joint(side ? 6 : 4), r.joint(side ? 7 : 5), r.hand(side))).toBeGreaterThan(0.5);
        out.push(bend(r.joint(side ? 11 : 8), r.joint(side ? 12 : 9), r.joint(side ? 13 : 10)));
      }
      expect(r.joint(0).y).toBeGreaterThan(0.8);
      return Math.min(...out);
    });
    expect(knees[0]).toBeGreaterThan(0.3);
    expect(knees[1]).toBeGreaterThan(knees[0] + 0.2);
  });

  it('kliky se při šlapání točí podle ujeté dráhy a jinak i ve skoku zůstanou vodorovně', () => {
    const m = new BmxMotion(0, 0, 0, 0);
    m.speed = 5;
    const start = m.crank, z0 = m.z;
    for (let i = 0; i < 90; i++) m.step({ ...neutral, pedal: true }, flat);
    const turns = (m.crank - start) / (2 * Math.PI);
    expect((m.z - z0) / turns).toBeCloseTo(4.43, 1);
    m.step({ ...neutral, jump: true, pedal: true }, flat);
    for (let i = 0; i < 30; i++) m.step({ ...neutral, pedal: true }, flat);
    expect(m.phase).toBe('air');
    expect(Math.abs(Math.sin(m.crank))).toBeLessThan(1e-6);
    const level = [0, 1].map((side) => bmxPedal(m.crank, side)[1]);
    expect(level[0]).toBeCloseTo(level[1], 6);
    expect(Math.abs(bmxPedal(Math.PI / 2, 0)[1] - BMX_CRANK[0])).toBeCloseTo(BMX_CRANK_R, 6);
    expect(bmxFootPitch(Math.PI, 0)).toBeGreaterThan(bmxFootPitch(0, 0));
    expect(BMX_STEP).toBeCloseTo(1 / 60, 9);
  });
});
