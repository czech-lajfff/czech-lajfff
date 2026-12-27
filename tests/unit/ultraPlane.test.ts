import { carInfo } from './carInfo';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Avatar } from '../../src/player/Avatar';
import { BONE, rimPoint, type RideRig } from '../../src/player/avatarPose';
import { posedEye } from '../../src/vehicles/boatView';
import { flightData } from '../../src/vehicles/flightDisplay';
import { CABIN_FLOOR, FLIGHT_DISPLAY, PILOT_SEAT, PLANE_KEY, PLANE_UP, YOKE, yokeRim, yokeSteer } from '../../src/vehicles/ultra/planeCabin';
import { beaconLevel, PLANE_LIGHTS, PlaneLights, strobeLevel } from '../../src/vehicles/ultra/planeLights';
import { MAT } from '../../src/vehicles/ultra/parts';
import { packPlane } from '../../src/vehicles/ultra/shellPack';

describe('letadlo Ultra', () => {
  it('drží rozměry jednoduchého modelu a strop trojúhelníků, zatažený podvozek zmizí', () => {
    for (const [level, max] of [['near', 75_000], ['mid', 14_000], ['far', 3_500]] as const) {
      const s = packPlane(PLANE_KEY, level), b = new THREE.Box3().setFromArray(s.solid.position), up = new THREE.Box3().setFromArray(packPlane(PLANE_UP, level).solid.position);
      expect(s.solid.index.length / 3).toBeLessThan(max);
      expect(s.solid.position.every(Number.isFinite) && s.solid.normal.every(Number.isFinite)).toBe(true);
      expect(b.max.x).toBeCloseTo(5, 1); expect(-b.min.x).toBeCloseTo(5, 1);
      expect(b.max.z).toBeLessThan(3.75); expect(b.min.z).toBeGreaterThan(-4.1); expect(b.max.y).toBeLessThan(3.2);
      expect(Math.abs(b.min.y)).toBeLessThan(0.03); expect(up.min.y).toBeGreaterThan(0.5);
    }
  });

  it('pilot má ruce na řízení, oči pod stropem a nad přístrojovou deskou', () => {
    for (const roll of [0, 1, -1]) {
      const a = new Avatar(), rim = yokeRim(yokeSteer(roll));
      const rig: RideRig = { crank: null, crankR: 0, grip: null, recline: 0.04, wheelGrip: [0.18, YOKE.hub[1] - PILOT_SEAT[1], YOKE.hub[2] - PILOT_SEAT[2]],
        wheelRim: rim, footwell: [CABIN_FLOOR - PILOT_SEAT[1], YOKE.hub[2] - PILOT_SEAT[2] + 0.2] };
      a.root.position.set(...PILOT_SEAT);
      a.animate(1 / 60, 0, 'sit', rig); a.animate(1, 0, 'sit', rig); a.root.updateMatrixWorld(true);
      const eye = posedEye(a.bones, a.dims, new THREE.Vector3()).multiplyScalar(a.scale).add(a.root.position);
      [BONE.L_FOREARM, BONE.R_FOREARM].forEach((b, side) => {
        const palm = a.bones[b].localToWorld(new THREE.Vector3(0, -(a.dims.forearm + a.dims.handLen * 0.5), 0));
        expect(palm.distanceTo(new THREE.Vector3(...YOKE.hub).add(new THREE.Vector3(...rimPoint(rim, side as 0 | 1)))), `řízení ${roll}, ruka ${side}`).toBeLessThan(0.14);
      });
      expect(eye.y).toBeGreaterThan(FLIGHT_DISPLAY.at[1] + 0.2); expect(eye.y).toBeLessThan(2.02);
      expect(a.bones[BONE.L_FOOT].getWorldPosition(new THREE.Vector3()).y).toBeGreaterThan(CABIN_FLOOR);
      a.dispose();
    }
  });

  it('displej ukazuje stoupání, náklon vpravo a kurz podle světových stran', () => {
    const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
    expect(flightData(q(0, Math.PI, 0), 50, 320.4)).toEqual({ pitch: 0, bank: 0, speed: 180, alt: 320, course: 0 });
    expect(flightData(q(0, Math.PI / 2, 0), 0, 0).course).toBe(90);
    expect(flightData(q(-0.1745, 0, 0), 0, 0)).toMatchObject({ pitch: 10, course: 180 });
    expect(flightData(q(0, 0, Math.PI / 6), 0, 0).bank).toBe(30);
    expect(flightData(q(0, 0, -Math.PI * 5 / 6), 0, 0).bank).toBe(-150);
  });

  it('má červené světlo vlevo, zelené vpravo a bílé vzadu, záře sedí na svítilnách modelu', () => {
    const [red, green, tail] = PLANE_LIGHTS;
    expect(red.at[0]).toBeGreaterThan(4.9); expect(red.color[0]).toBeGreaterThan(red.color[1] * 5);
    expect(green.at[0]).toBeLessThan(-4.9); expect(green.color[1]).toBeGreaterThan(green.color[0] * 5);
    expect(tail.at[2]).toBeLessThan(-3.8); expect(Math.min(...tail.color)).toBeGreaterThan(0.8);
    for (const level of ['near', 'mid', 'far'] as const) {
      const m = packPlane(PLANE_KEY, level).solid;
      for (const [l, mat] of [[red, MAT.NAV], [green, MAT.NAV], [tail, MAT.HEAD]] as const) {
        const near = Array.from(carInfo(m.aInfo, 0).keys()).filter((i) => (m.aInfo[i * 4] & 127) === mat).map((i) => Math.hypot(...l.at.map((c, k) => c - m.position[i * 3 + k])));
        expect(Math.min(...near), level).toBeLessThan(0.12);
      }
    }
  });

  it('maják pulzuje, křídla blikají dvojitě a ve dne poziční světla nesvítí', () => {
    const steps = Array.from({ length: 660 }, (_, i) => i / 60), rises = (f: (t: number) => number) => steps.filter((t, i) => i > 0 && f(t) > 0.5 && f(steps[i - 1]) <= 0.5).length;
    expect(rises(beaconLevel)).toBe(10); expect(rises(strobeLevel)).toBeGreaterThanOrEqual(16);
    const l = new PlaneLights(), on = l.mesh.material.uniforms.uOn.value as THREE.Vector3;
    l.update(true, 0, 0.1); expect(on.x).toBe(0); expect(on.y).toBeGreaterThan(0.2);
    l.update(true, 1, 0); expect(on.x).toBe(1); expect(on.y).toBeGreaterThan(0.9);
    l.update(false, 1, 0); expect(l.mesh.visible).toBe(false);
    l.dispose();
  });
});
