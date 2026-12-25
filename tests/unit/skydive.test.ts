import { describe, expect, it } from 'vitest';
import { sanitizeSave, SAVE_VERSION } from '../../src/save/Save';
import { readSkydive, recordLanding } from '../../src/sports/skydiveProgress';
import {
  CANOPY_SINK, controlledTouchdown, FREEFALL_SPEED, JUMP_STEP, jumpWeatherOk, stepJump, tandemInput,
  type JumpInput, type JumpState,
} from '../../src/sports/skydivePhysics';

const exit: JumpState = { x: 0, y: 180, z: -310, vx: 0, vy: 0, vz: 33, heading: 0, elapsed: 0, openFor: -1 };
const neutral: JumpInput = { open: false, brake: 0, track: 0, turn: 0 };
const air = (s: JumpState, wx = 0) => ({ height: s.y, wx, wz: 0 });

describe('model seskoku', () => {
  it('přebírá rychlost letadla a plynule se blíží koncové rychlosti', () => {
    let s = stepJump(exit, neutral, air(exit));
    expect(s.z).toBeGreaterThan(exit.z + 0.5);
    expect(s.vy).toBeCloseTo(-9.81 * JUMP_STEP);
    for (let k = 0; k < 60 * 45; k++) s = stepJump(s, neutral, air(s));
    expect(s.vy).toBeCloseTo(-FREEFALL_SPEED, 4);
    // Výskok ze střemhlavého letu nesmí okamžitě smazat zděděnou svislou rychlost.
    const steep = { ...exit, vy: -60 };
    const next = stepJump(steep, neutral, air(steep));
    expect(next.vy).toBeGreaterThan(steep.vy);
    expect(next.vy).toBeLessThan(-FREEFALL_SPEED);
  });

  it('otevírá až po oddělení od letadla a nad herním minimem', () => {
    const open = { ...neutral, open: true }, ready = { ...exit, elapsed: 1 };
    expect(stepJump(exit, open, air(exit)).openFor).toBe(-1);
    expect(stepJump(ready, open, { ...air(ready), height: 24 }).openFor).toBe(-1);
    expect(stepJump(ready, open, air(ready)).openFor).toBe(JUMP_STEP);
  });

  it('otevřený vrchlík zpomaluje pád, brzdí a je snášen větrem', () => {
    const fly = (brake: number, wx: number, turn = 0) => {
      let s = { ...exit, openFor: 0, vy: -FREEFALL_SPEED };
      for (let k = 0; k < 240; k++) s = stepJump(s, { ...neutral, brake, turn }, air(s, wx));
      return s;
    };
    expect(fly(0, 0).vy).toBeCloseTo(-CANOPY_SINK, 3);
    expect(fly(1, 0).vz).toBeLessThan(fly(0, 0).vz - 5);
    expect(fly(1, 0).vy).toBeGreaterThan(fly(0, 0).vy);
    expect(fly(0, 8).x - fly(0, 0).x).toBeGreaterThan(28);
    expect(fly(0, 0, 0.3).x).toBeLessThan(-15); // vpravo při letu na jih je západ
    expect(fly(0, 0, -0.3).x).toBeGreaterThan(15);
  });

  it('dokončí klidný tandem v terči, rizikové dopady neuznává', () => {
    let s = { ...exit };
    for (let k = 0; k < 60 * 60 && s.y > 0; k++) {
      s = stepJump(s, tandemInput(s, air(s), -s.x, -s.z, s.y), air(s));
    }
    expect(s.y).toBeLessThanOrEqual(0);
    expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(20);
    expect(controlledTouchdown(s)).toBe(true);
    expect(controlledTouchdown({ ...s, openFor: -1 })).toBe(false);
    expect(controlledTouchdown({ ...s, vy: -8 })).toBe(false);
    expect(controlledTouchdown({ ...s, vx: 20 })).toBe(false);
  });

  it('povoluje snos v 8 m/s, ale blokuje bouřku, silný vítr i nárazy', () => {
    expect(jumpWeatherOk(false, 8, 12)).toBe(true);
    expect(jumpWeatherOk(true, 0, 0)).toBe(false);
    expect(jumpWeatherOk(false, 10.1, 11)).toBe(false);
    expect(jumpWeatherOk(false, 8, 14.1)).toBe(false);
  });
});

it('převádí v4 bez odemčení, čte jen platný rekord a udržuje lepší výsledek', () => {
  const d = { pos: [0, 0] as [number, number], heading: 0, money: 123 };
  expect(sanitizeSave({ v: 4, money: 100 }, d)).toMatchObject({ v: SAVE_VERSION, money: 100, skydive: readSkydive() });
  const done = recordLanding(readSkydive(), true, 15);
  expect(done).toEqual({ tandemDone: true, best: null });
  const best = recordLanding(recordLanding(done, false, 5), false, 12);
  expect(sanitizeSave({ v: SAVE_VERSION, skydive: best }, d)?.skydive).toEqual({ tandemDone: true, best: 5 });
  expect(readSkydive({ tandemDone: true, best: -1 }).best).toBeNull();
  expect(readSkydive({ tandemDone: false, best: 0 }).best).toBeNull();
});
