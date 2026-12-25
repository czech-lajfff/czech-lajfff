// Směr náklonu a zatáčky letadla: příď +Z, nahoru +Y, takže vpravo je −X.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { airAttitude } from '../../src/vehicles/flightModel';

const fly = (heading: number, roll: number, hold: number, coast: number, yaw = 0) => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading), dt = 1 / 60;
  const right = new THREE.Vector3(-Math.cos(heading), 0, Math.sin(heading)); // vpravo od původního směru
  for (let t = 0; t < hold; t += dt) airAttitude(q, 0, roll, yaw, 1, 0, dt);
  for (let t = 0; t < coast; t += dt) airAttitude(q, 0, 0, 0, 1, 0, dt);
  const axis = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q);
  return { rightWing: axis(-1, 0, 0).y, nose: axis(0, 0, 1).dot(right), lift: axis(0, 1, 0).dot(right) };
};

describe('náklon letadla', () => {
  for (const h of [0, 1.2, -2.5]) {
    it(`D: pravé křídlo dolů, vztlak i příď vpravo (kurz ${h})`, () => {
      const r = fly(h, 1, 0.25, 1);
      expect(r.rightWing).toBeLessThan(-0.2);
      expect(r.nose).toBeGreaterThan(0.1);
      expect(r.lift).toBeGreaterThan(0.1);
    });
    it(`A: zrcadlově vlevo (kurz ${h})`, () => {
      const d = fly(h, 1, 0.25, 1), a = fly(h, -1, 0.25, 1);
      expect(a.rightWing).toBeCloseTo(-d.rightWing, 6);
      expect(a.nose).toBeCloseTo(-d.nose, 6);
      expect(a.lift).toBeCloseTo(-d.lift, 6);
    });
  }
  it('bez náklonu letí rovně, směrovka Q točí vlevo', () => {
    expect(fly(0, 0, 1, 1).nose).toBeCloseTo(0, 6);
    expect(fly(0, 0, 0.5, 0, 1).nose).toBeLessThan(-0.05);
  });
});
