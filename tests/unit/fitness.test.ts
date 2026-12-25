import { expect, it } from 'vitest';
import { nextDecay, restedFitness, trainedFitness, fitnessEnergy, trainSet } from '../../src/player/fitness';
import { sanitizeSkills } from '../../src/player/skills';
import { readEnergy } from '../../src/player/energy';

const day = 86_400_000, now = 17 * day;
it('starý save dostane ochranný týden; online a offline úbytek je stejný', () => {
  const start = restedFitness(sanitizeSkills({ fitness: 10000, decayAt: Infinity }), now);
  expect(start.decayAt).toBe(nextDecay(now));
  expect(restedFitness(start, now + 7 * day)).toBe(start);
  const end = now + 63 * day;
  const once = restedFitness(start, end);
  expect(once.fitness).toBeCloseTo(5000);
  expect(restedFitness(restedFitness(start, now + 30 * day), end).fitness).toBeCloseTo(once.fitness);
  expect(restedFitness(once, end)).toBe(once);
});

it('trénink šetří energii při aktivní námaze, ne při spánku či bdění', () => {
  const e = readEnergy({ at: now, level: 50 });
  for (const effort of ['run', 'swim', 'bike', 'sleep', 'off', 'awake', 'walk'] as const) {
    const base = fitnessEnergy(e, now + day / 24, effort, 0).level;
    const trained = fitnessEnergy(e, now + day / 24, effort, 405000).level;
    if (['run', 'swim', 'bike'].includes(effort)) expect(trained).toBeCloseTo(50 - (50-base)*0.8);
    else expect(trained).toBe(base);
  }
});

it('adaptace se obnovuje ve skutečném čase, ne počtem kroků nebo načtením savu', () => {
  const full = trainedFitness(sanitizeSkills(null), 'cycle', 80000, false, now);
  expect(full.fitness).toBe(10000);
  expect(trainedFitness(sanitizeSkills(full), 'run', 20000, false, now).fitness).toBe(full.fitness);
  expect(trainedFitness(full, 'swim', 5000, false, now + day / 2).fitness).toBe(15000);
  expect(trainedFitness(full, 'run', 1000, true, now + day)).toBe(full);
});

it('po návratu z posilovny zůstanou výsledky série i vyčerpaná rezerva', () => {
  const full = trainedFitness(sanitizeSkills(null), 'run', 20000, false, now);
  const loaded = sanitizeSkills({ ...full, strength:10, boxing:5 });
  expect(trainedFitness(loaded, 'run', 20000, false, now)).toEqual({ ...full, strength:10, boxing:5 });
});

it('venkovní série používá stejnou dávku kondice a síly jako závaží v posilovně', () => {
  const start = sanitizeSkills(null);
  const weights = trainSet(start, true, 12, false, now);
  expect(weights.fitness).toBe(24);
  expect(weights.strength).toBe(60);
  expect(weights.boxing).toBe(0);
  expect(trainSet(start, true, 12, true, now)).toBe(start);
  expect(trainSet(start, true, NaN, false, now)).toBe(start);
});
