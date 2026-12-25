import { expect, it } from 'vitest';
import { FallHeightTracker, INJURY_TIME, needsFallEmergency, recoverySpeed } from '../../src/player/fallRecovery';
it('po tvrdém dopadu se chůze vrací plynule bez trvalého následku', () => {
  expect(recoverySpeed(3)).toBeCloseTo(0.35);
  expect(recoverySpeed(INJURY_TIME / 2)).toBeCloseTo(0.675);
  expect(recoverySpeed(-1)).toBe(1);
});


it('měří pád k vyřešené opoře a vstup do vody jej zruší', () => {
  const fall = new FallHeightTracker();
  expect(fall.step(20, 19, false, false)).toBeNull();
  expect(fall.step(19, 12, false, false)).toBeNull();
  expect(fall.step(12, 10, true, false)).toBe(10);
  expect(fall.step(10, 10, true, false)).toBeNull();
  fall.step(20, 15, false, false);
  expect(fall.step(15, 2, false, true)).toBeNull();
  expect(fall.step(2, 2, true, false)).toBeNull();
  fall.step(20, 19, false, false);
  fall.reset();
  expect(fall.step(1, 1, true, false)).toBeNull();
});


it('závažný pád začíná nad osmi metry a neplatné údaje jej nevyvolají', () => {
  expect(needsFallEmergency(8)).toBe(false);
  expect(needsFallEmergency(8.01)).toBe(true);
  expect(needsFallEmergency(NaN)).toBe(false);
  expect(needsFallEmergency(Infinity)).toBe(false);
});


it('režim boha nevyvolá záchrannou službu ani při vysokém pádu', () => {
  expect(needsFallEmergency(20, true)).toBe(false);
  expect(needsFallEmergency(20, false)).toBe(true);
});

it.each(['zachycení', 'výlez', 'žebřík'])('%s přeruší měření pádu', () => {
  const fall = new FallHeightTracker();
  fall.step(20, 15, false, false);
  fall.reset();
  fall.step(10, 9, false, false);
  expect(fall.step(9, 8, true, false)).toBe(2);
  expect(needsFallEmergency(2)).toBe(false);
});
