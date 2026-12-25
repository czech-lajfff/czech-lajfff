import { expect, it } from 'vitest';
import { fitnessRank, fitnessLevel, staminaRate, trainFitness } from '../../src/player/skills';
import { sanitizeSave, SAVE_VERSION } from '../../src/save/Save';

it('stejná vzdálenost posouvá úroveň čím dál pomaleji, až na strop', () => {
  const p = trainFitness(0, 'run', 10000, false);
  expect(fitnessLevel(p)).toBe(2);
  expect(fitnessRank(p) - 1).toBeGreaterThan(fitnessRank(2 * p) - fitnessRank(p));
  expect(trainFitness(0, 'swim', 2500, false)).toBe(p);
  expect(trainFitness(0, 'cycle', 40000, false)).toBe(p);
  expect(trainFitness(p, 'run', 100, true)).toBe(p);
  expect(trainFitness(p, 'run', NaN, false)).toBe(p);
  expect(fitnessLevel(trainFitness(p, 'cycle', 1e9, false))).toBe(10);
  expect(staminaRate(1, true)).toBe(-0.12);
  expect(staminaRate(1, false)).toBe(0.18);
  expect(staminaRate(2, true)).toBeGreaterThan(-0.12);
  expect(staminaRate(10, true)).toBe(-0.06);
  expect(staminaRate(10, false)).toBeGreaterThan(0.18);
});

it('migrace v2 začne bez tréninku, v3 zachová i dílčí pokrok', () => {
  const def = { pos: [0, 0] as [number, number], heading: 0, money: 0 };
  const old = sanitizeSave({ v: 2, money: 55 }, def);
  expect(old).toMatchObject({ v: SAVE_VERSION, money: 55, skills: { fitness: 0 } });
  for (const [input, expected] of [[5234.5, 5234.5], [-1, 0], [Infinity, 0], ['5', 0]]) {
    expect(sanitizeSave({ ...old, skills: { fitness: input } }, def)?.skills.fitness).toBe(expected);
  }
});
