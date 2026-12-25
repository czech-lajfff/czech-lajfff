import { describe, expect, it } from 'vitest';
import {
  blendPose,
  BONE,
  boxingPose,
  fitnessPose,
  newPose,
  rotYZ,
  twoBoneIK,
} from '../../src/player/avatarPose';
import { bodyDims } from '../../src/player/avatarRig';
import { BODIES } from '../../src/people/archetypes';

/** konec dvojčlánku s absolutním úhlem horního a relativním úhlem dolního článku */
function endPoint(a: number, b: number, l1: number, l2: number): [number, number] {
  const [y1, z1] = rotYZ(-l1, 0, a);
  const [y2, z2] = rotYZ(-l2, 0, a + b);
  return [y1 + y2, z1 + z2];
}

const inPi = (a: number) => a >= -Math.PI - 1e-12 && a <= Math.PI + 1e-12;

describe('twoBoneIK okrajové případy', () => {
  it('nulová délka kosti vrátí konečné úhly a zbývající článek míří k cíli', () => {
    for (const bendBack of [true, false]) {
      expect(twoBoneIK(0, 0, -0.5, 0.2, 0, 0, bendBack)).toEqual([0, 0]);
      for (const [l1, l2] of [[0, 0.4], [0.4, 0]] as const) {
        const [a, b] = twoBoneIK(0, 0, -0.5, 0.2, l1, l2, bendBack);
        expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
        expect(inPi(a) && inPi(b)).toBe(true);
        const length = l1 || l2;
        const distance = Math.hypot(0.5, 0.2);
        const [y, z] = endPoint(a, b, l1, l2);
        expect(y).toBeCloseTo((-0.5 / distance) * length, 9);
        expect(z).toBeCloseTo((0.2 / distance) * length, 9);
      }
    }
  });

  it('vrací úhly v (−π, π], i když cíl leží blízko nebo nad kořenem', () => {
    // poslední případ odpovídá nízké hrazdě s přednoženým cílem (poměr stehenní kosti a holeně)
    const targets: [number, number, number, number, boolean][] = [
      [0, 0, 0, 0.2, true],
      [0, 0, 0.265, 0.36, true],
      [0, 0, 0.1, -0.3, false],
      [0.25, -0.1, 0.25, 0.5, false],
    ];
    for (const [ry, rz, ty, tz, bendBack] of targets) {
      for (const [l1, l2] of [[0.4, 0.45], [0.403, 0.435], [0.33, 0.26]] as const) {
        const [a, b] = twoBoneIK(ry, rz, ty, tz, l1, l2, bendBack);
        expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
        expect(inPi(a) && inPi(b)).toBe(true);
        const tx = ty - ry, tz2 = tz - rz, dist = Math.hypot(tx, tz2);
        const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.99999);
        const [y, z] = endPoint(a, b, l1, l2);
        expect(y).toBeCloseTo((tx / dist) * d, 9);
        expect(z).toBeCloseTo((tz2 / dist) * d, 9);
      }
    }
  });

  it('mimo dosah (ven i dovnitř) udrží směr k cíli a konečné úhly', () => {
    const l1 = 0.4, l2 = 0.45;
    for (const bendBack of [true, false]) {
      for (const [ty, tz] of [[-2, 0], [0, 2], [1.5, -1.5], [0.001, 0.0005], [0, 0]] as const) {
        const [a, b] = twoBoneIK(0, 0, ty, tz, l1, l2, bendBack);
        expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
        expect(inPi(a) && inPi(b)).toBe(true);
        const dist = Math.hypot(ty, tz);
        const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.99999);
        const [y, z] = endPoint(a, b, l1, l2);
        expect(Math.hypot(y, z)).toBeCloseTo(d, 9);
        if (dist > 0) {
          expect(y * (ty / dist) + z * (tz / dist)).toBeCloseTo(d, 9);
        }
      }
    }
  });

  it('prolnutí póz jde přes ±π po nejkratší dráze, ne přes nulu', () => {
    const deg = Math.PI / 180;
    for (const sign of [1, -1]) {
      const a = newPose(), b = newPose(), mid = newPose();
      a.rot[BONE.L_THIGH * 3] = sign * 179 * deg;
      b.rot[BONE.L_THIGH * 3] = -sign * 179 * deg;
      blendPose(a, b, 0.5, mid);
      // střed přechodu +179° → −179° leží u ±180°, nikoli u 0°
      expect(Math.abs(mid.rot[BONE.L_THIGH * 3])).toBeCloseTo(Math.PI, 9);
      blendPose(a, b, 0, mid);
      expect(mid.rot[BONE.L_THIGH * 3]).toBeCloseTo(sign * 179 * deg, 9);
      blendPose(a, b, 1, mid);
      expect(mid.rot[BONE.L_THIGH * 3]).toBeCloseTo(-sign * 179 * deg, 9);
    }
  });

  it('nízká hrazda i nulové paže v boxerském krytu zůstanou konečné bez úhlů mimo ±π', () => {
    const d = bodyDims(BODIES.findIndex((b) => b.id === 'man'));
    for (const phase of [0, 0.25, 0.5]) {
      const pose = fitnessPose(d, 'pullup', phase, newPose(), { barY: 1.12 });
      expect([...pose.rot].every((a) => Number.isFinite(a) && inPi(a))).toBe(true);
    }
    expect(inPi(fitnessPose(d, 'pullup', 0, newPose(), { barY: 1.12 }).rot[BONE.L_THIGH * 3])).toBe(true);

    const noArms = { ...d, upperArm: 0, forearm: 0, handLen: 0 };
    for (const move of ['guard', 'jab', 'slip'] as const) {
      const pose = boxingPose(noArms, 0, move, newPose());
      expect(Number.isFinite(pose.pelvisY + pose.pelvisZ)).toBe(true);
      expect([...pose.rot].every(Number.isFinite)).toBe(true);
    }
  });
});
