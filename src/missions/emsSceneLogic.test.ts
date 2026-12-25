import { expect, it } from 'vitest';
import { canContinueEmsOnFoot, canExitForEms, findEntrance, loadingPoint } from './emsSceneLogic';

const patient = { x: 0, z: 0 };

it('vystoupit jde jen ze zastavené sanitky poblíž místa práce', () => {
  expect(canExitForEms(0, { x: 30, z: 0 }, patient)).toBe(true);
  expect(canExitForEms(0.8, patient, patient)).toBe(false);
  expect(canExitForEms(0, { x: 30.01, z: 0 }, patient)).toBe(false);
  for (const speed of [-0.8, Number.NaN, Infinity, -Infinity]) expect(canExitForEms(speed, patient, patient)).toBe(false);
  expect(canExitForEms(-0.79, { x: 18, z: 24 }, patient)).toBe(true); // 3–4–5: právě 30 m
});

it('pěšky zůstává posádka u pacienta nebo u své sanitky', () => {
  const ambulance = { x: 20, z: 0 };
  expect(canContinueEmsOnFoot({ x: 65, z: 0 }, patient, ambulance)).toBe(true);
  expect(canContinueEmsOnFoot({ x: 65.01, z: 0 }, patient, ambulance)).toBe(false);
  expect(canContinueEmsOnFoot({ x: -24, z: 0 }, patient, { x: 100, z: 0 })).toBe(true);
});

it('nakládá se za zádí podle směru vozu', () => {
  const p = loadingPoint({ x: 10, z: 10 }, Math.PI / 2);
  expect(p.x).toBeLessThan(6);
  expect(p.z).toBeCloseTo(10);
});

it('vchod příjmu leží na nejbližší rovné stěně a zdravotník stojí 2 m před ním', () => {
  /** Stěna v rovině x = 10 od z = −8 do 8. */
  const ray = (x: number, z: number, x1: number, z1: number) => {
    const length = Math.hypot(x1 - x, z1 - z), t = (10 - x) / (x1 - x);
    return t > 0 && t < 1 && Math.abs(z + (z1 - z) * t) < 8 ? t * length : length;
  };
  const e = findEntrance({ x: 0, z: 0 }, ray, () => true)!;
  expect(e.wall.x).toBeCloseTo(9.94);
  expect(e.desk.x).toBeCloseTo(8);
  expect(Math.sin(e.heading)).toBeCloseTo(-1);
  expect(findEntrance({ x: 0, z: 0 }, ray, () => false)).toBeNull();
  expect(findEntrance({ x: -40, z: 0 }, ray, () => true)).toBeNull();
});

it.each([3, 6, 10, -3, -10])('dveře příjmu leží rovně i na stěně pootočené o %s°', deg => {
  const a = deg * Math.PI / 180, nx = -Math.cos(a), nz = Math.sin(a); // kolmice stěny ven
  const ray = (x: number, z: number, x1: number, z1: number) => {
    const length = Math.hypot(x1 - x, z1 - z), t = -(10 + x * nx + z * nz) / ((x1 - x) * nx + (z1 - z) * nz);
    return t > 0 && t < 1 ? t * length : length;
  };
  const e = findEntrance({ x: 0, z: 0 }, ray, () => true)!;
  expect(Math.sin(e.heading)).toBeCloseTo(nx, 2);
  expect(Math.cos(e.heading)).toBeCloseTo(nz, 2);
});
