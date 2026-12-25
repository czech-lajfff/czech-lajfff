import { expect, it } from 'vitest';
import { dogFetchTarget, dogProfile, dogRunLineInside, inDogRun, stepDogRun, type DogRun } from '../../src/city/dogLogic';

const square: DogRun = { p: [0, 0, 20, 0, 20, 20, 0, 20] };

it('requires a mapped polygon and excludes points, ordinary parks and holes', () => {
  const withHole: DogRun = { p: square.p, holes: [[9, 3, 11, 3, 11, 17, 9, 17]] };
  expect(inDogRun(5, 10, withHole)).toBe(true);
  expect(inDogRun(10, 10, withHole)).toBe(false);
  expect(inDogRun(21, 10, withHole)).toBe(false);
  expect(dogRunLineInside(5, 10, 15, 10, withHole)).toBe(false);
  expect(dogRunLineInside(5, 10, 5, 15, withHole)).toBe(true);
});

it('picks a short fetch inside the run and returns along the same safe path', () => {
  const run: DogRun = { p: square.p, holes: [[9, 3, 11, 3, 11, 17, 9, 17]] };
  const target = dogFetchTarget(5, 10, run, () => 0);
  expect(target).toEqual({ x: 5, z: 12 });
  expect(dogRunLineInside(5, 10, target!.x, target!.z, run)).toBe(true);
  expect(dogRunLineInside(target!.x, target!.z, 5, 10, run)).toBe(true);
});

it('moves from off-lead following through throw, fetch and return without leaving the polygon', () => {
  const dog = dogProfile(17, 1)!;
  dog.rnd = () => 0;
  const owner = { x: 5, z: 10, h: 0 };
  const run: DogRun = { p: square.p };
  const phases = new Set<string>();
  const balls = new Set<string>();
  let held = false, px = dog.x, pz = dog.z, gap = Infinity;
  for (let i = 0; i < 180; i++) {
    const motion = stepDogRun(dog, owner, run, 0.1)!;
    phases.add(dog.play!.phase);
    if (motion.ball) balls.add(motion.ball.mode);
    held ||= motion.holdOwner;
    // Pes neskáče na místo páníčka ani při hodu: za 0,1 s nejvýš 0,42 m.
    if (i > 0) expect(Math.hypot(dog.x - px, dog.z - pz)).toBeLessThan(0.43);
    if (motion.ball?.mode === 'flight') gap = Math.min(gap, Math.hypot(dog.x - owner.x, dog.z - owner.z));
    px = dog.x; pz = dog.z;
    expect(inDogRun(dog.x, dog.z, run)).toBe(true);
    if (motion.ball) expect(inDogRun(motion.ball.x, motion.ball.z, run)).toBe(true);
  }
  expect(phases).toEqual(new Set(['follow', 'throw', 'fetch', 'return']));
  expect(balls).toEqual(new Set(['flight', 'ground', 'carried']));
  expect(held).toBe(true);
  expect(gap).toBeGreaterThan(0.8);
});

it('ends off-lead play when the owner leaves the run', () => {
  const dog = dogProfile(23, 1)!;
  dog.rnd = () => 0;
  const run: DogRun = { p: square.p };
  stepDogRun(dog, { x: 5, z: 10, h: 0 }, run, 0.1);
  expect(dog.play).toBeDefined();
  expect(stepDogRun(dog, { x: 25, z: 10, h: 0 }, run, 0.1)).toBeNull();
  expect(dog.play).toBeUndefined();
});
