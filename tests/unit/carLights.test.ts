import { expect, it } from 'vitest';
import { playerLamps } from '../../src/vehicles/carLampMesh';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { brakeOn, litIndicator, rollWheel, steerWheel } from '../../src/vehicles/carLights';

it('blinkr má 90 period za minutu a nemění stranu', () => {
  for (const side of [-1, 0, 1]) for (let n = 0; n < 90; n++) {
    expect(litIndicator(side, (n + 0.25) / 1.5)).toBe(side);
    expect(litIndicator(side, (n + 0.75) / 1.5)).toBe(0);
  }
});
it('valení podle dráhy, natočení podle křivosti', () => {
  expect(rollWheel(0, -0.6, 0.3)).toBe(-2);
  expect(rollWheel(1, 0, 0.3)).toBe(1);
  expect(steerWheel(0.1, 1, 2.5)).toBeCloseTo(Math.atan(0.25));
  expect(steerWheel(-1, 0.1, 2.5)).toBe(-0.6);
  expect(steerWheel(1, 0, 2.5)).toBe(0);
});
it('brzdění při zpomalení, přechodu směru i ruční brzdě', () => {
  expect(brakeOn(2, 1, 0.1, 0, false)).toBe(true);
  expect(brakeOn(-2, -3, 0.1, -1, false)).toBe(false);
  expect(brakeOn(-0.1, 0.3, 0.1, 1, false)).toBe(true);
  expect(brakeOn(0, 0, 0.1, 0, true)).toBe(true);
});

it('čtyři nezávislé svítilny bez růstu proti původním dvěma kvádrům', () => {
  const { mesh, update } = playerLamps(BODY_SPECS.estate);
  expect(mesh.geometry.index!.count / 3).toBe(24);
  const c = mesh.geometry.getAttribute('color');
  update(false, true, -1, false);
  const rightAmber = c.getY(32);
  expect(rightAmber).toBeGreaterThan(0.3);
  expect(c.getY(44)).toBeLessThan(0.02);
  expect(c.getX(28)).toBe(1);
  update(true, false, 1, true);
  expect(c.getY(24)).toBeGreaterThan(0.9);
  expect(c.getY(44)).toBe(rightAmber);
  expect(c.getY(32)).toBeLessThan(0.02);
});

it('výstražná světla blikají na obou koncích; poškozený světlomet zůstane tmavý', () => {
  const { mesh, update } = playerLamps(BODY_SPECS.hatchback);
  const c = mesh.geometry.getAttribute('color');
  update(false, false, 0, false, true, 0);
  expect(c.getY(8)).toBeGreaterThan(0.3); // levý přední blinkr
  expect(c.getY(20)).toBeGreaterThan(0.3); // pravý přední blinkr
  expect(c.getY(32)).toBeGreaterThan(0.3); // levý zadní blinkr
  expect(c.getY(44)).toBeGreaterThan(0.3); // pravý zadní blinkr
  update(false, false, 0, false, true, 1);
  expect(c.getX(0)).toBeLessThan(0.05); // rozbitý levý přední celek je zhasnutý
  expect(c.getY(20)).toBeGreaterThan(0.3);
});
