// Po týdnu bez tréninku ubývá zásoba ekvivalentních metrů jednou za skutečný den.
// Poločas osmi týdnů je herní parametr, nikoli převod bodů na VO₂max.
import type { Skills } from './skills';
import type { Effort, Energy } from './energy';
import { advanceEnergy } from './energy';
import { fitnessRank, trainFitness, type Activity } from './skills';

const DAY = 86_400_000;
export function restedFitness(s: Skills, now: number): Skills {
  if (!s.decayAt || s.decayAt > now + 8 * DAY) return { ...s, decayAt: nextDecay(now) };
  if (now < s.decayAt) return s;
  const days = 1 + Math.floor((now - s.decayAt) / DAY);
  return { ...s, fitness: s.fitness * 2 ** (-days / 56), decayAt: s.decayAt + days * DAY };
}

export const nextDecay = (now: number) => now + 8 * DAY;

// Adaptace má rezervu na 10 km ekvivalentního běhu a průběžně ji obnoví
// za 24 hodin. Ani nepřetržité šlapání tak nezíská 405 km bodů za jediný den.
const DAILY_GAIN = 10_000;
export function trainedFitness(s: Skills, activity: Activity, metres: number, godMode: boolean, now: number): Skills {
  if (godMode || !Number.isFinite(metres) || metres <= 0) return s;
  const rested = restedFitness(s, now);
  const ready = Math.max(now, Math.min(now + DAY, rested.recoveredAt ?? now));
  const available = DAILY_GAIN * (1 - (ready - now) / DAY);
  const target = trainFitness(rested.fitness, activity, metres, false);
  const gain = Math.min(available, target - rested.fitness);
  return { ...rested, fitness: rested.fitness + gain, decayAt: nextDecay(now),
    recoveredAt: ready + gain / DAILY_GAIN * DAY };
}

// Úspora se týká jen námahy, nikoli bdění či spánku. Zkrátíme účtovaný čas
// před ořezem energie na 0..100; skutečné razítko zůstává beze změny.
export function fitnessEnergy(s: Energy, now: number, effort: Effort, points: number): Energy {
  if (!s.at || !points || (effort !== 'run' && effort !== 'swim' && effort !== 'bike'))
    return advanceEnergy(s, now, effort);
  const saving = (fitnessRank(points) - 1) / 9 * 0.2;
  return advanceEnergy({ ...s, at: s.at + Math.max(0, now - s.at) * saving }, now, effort);
}

/** Body za skutečné sekundy opakování; Kondice čerpá stejnou rezervu jako běh. */
export function trainSet(s: Skills, weights: boolean, seconds: number, godMode: boolean, now: number): Skills {
  if (godMode || !Number.isFinite(seconds) || seconds <= 0) return s;
  return { ...trainedFitness(s, 'run', seconds * 2, false, now),
    strength: trainFitness(s.strength, 'run', seconds * (weights ? 5 : 2), false),
    boxing: weights ? s.boxing : trainFitness(s.boxing, 'run', seconds * 5, false) };
}
