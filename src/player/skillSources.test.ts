import { expect, it } from 'vitest';
import { CRASH_PENALTY_METRES, DriveLog, shiftGains, workGains, type DriveSample } from './skillSources';
import { fitnessLevel, mastery, practise, sanitizeSkills, steeringCalm, swimSpeed, turbulenceFelt } from './skills';

const car = (x: number, id = 1): DriveSample => ({ id, kind: 'road', x, z: 0, airborne: false });
const plane = (airborne: boolean): DriveSample => ({ id: 2, kind: 'plane', x: 0, z: 0, airborne });

function drive(log: DriveLog, from: number, metres: number): number {
  let sum = 0;
  for (let x = from; x <= from + metres; x += 1) sum += log.step(car(x), 0.1)?.[1] ?? 0;
  return sum;
}

it('řízení roste jen ujetými metry bez nehody', () => {
  const log = new DriveLog();
  expect(drive(log, 0, 1000)).toBeCloseTo(250);
  log.crash(1); // lehký dotyk při parkování
  expect(log.recovering).toBe(0);
  log.crash(8);
  expect(drive(log, 1000, CRASH_PENALTY_METRES)).toBe(0);
  expect(drive(log, 2000, 1000)).toBeCloseTo(250);
});

it('přenesení, výměna vozu ani stání nic nepřidají', () => {
  const log = new DriveLog();
  log.step(car(0), 0.1);
  expect(log.step(car(5000), 0.1)).toBeNull();
  expect(log.step(car(5000), 0.1)).toBeNull();
  expect(log.step(car(5001, 7), 0.1)).toBeNull();
  expect(log.step(null, 0.1)).toBeNull();
});

it('pilot se učí ve vzduchu a za přistání po skutečném letu', () => {
  const log = new DriveLog();
  log.step(plane(false), 1);
  let air = 0;
  for (let i = 0; i < 60; i++) air += log.step(plane(true), 1)?.[1] ?? 0;
  expect(air).toBe(300);
  expect(log.step(plane(false), 1)).toEqual(['piloting', 400]);
  expect(log.step(plane(false), 1)).toBeNull();
  log.step(plane(true), 1);
  expect(log.step(plane(false), 1)).toBeNull(); // krátký poskok
});

it('práce přidává dovednost, kterou opravdu používá, a lépe odvedená víc', () => {
  expect(workGains('ambulance', 5).map(([s]) => s)).toEqual(['firstAid', 'strength']);
  expect(workGains('courier', 5)[0][1]).toBeGreaterThan(workGains('courier', 1)[0][1]);
  expect(workGains('race', 5)).toEqual([]);
  expect(shiftGains('stall')[0][0]).toBe('speech');
  expect(shiftGains('toString')).toEqual([]);
});

it('staré uložení nové dovednosti nemá a nic se v něm nezmění; poškozená hodnota je nula', () => {
  expect(sanitizeSkills({ fitness: 10, strength: 5, boxing: 1 })).toEqual({ fitness: 10, strength: 5, boxing: 1 });
  expect(sanitizeSkills({ driving: 20, piloting: -4, speech: 'x' })).toEqual({ fitness: 0, strength: 0, boxing: 0, driving: 20 });
  const s = sanitizeSkills(null);
  expect(practise(s, 'driving', 5000, true)).toBe(s);
  expect(practise(s, 'driving', NaN, false)).toBe(s);
  expect(fitnessLevel(practise(s, 'driving', 5000, false).driving!)).toBe(2);
  expect(practise(s, 'driving', 1e12, false).driving).toBe(405000);
});

it('účinky začínají na dnešních hodnotách a mají strop', () => {
  expect(mastery(undefined)).toBe(0);
  expect(mastery(1e9)).toBe(1);
  expect(swimSpeed(0, 1)).toBe(swimSpeed(0, 1, 0));
  expect(swimSpeed(405000, 1, 405000)).toBeCloseTo(1.185);
  expect(steeringCalm(0.1, 0)).toBe(0.35);
  expect(steeringCalm(0.1, 405000)).toBeCloseTo(0.675);
  expect(steeringCalm(1.2, 405000)).toBe(1);
  expect(turbulenceFelt(0)).toBe(1);
  expect(turbulenceFelt(405000)).toBeCloseTo(0.4);
});
