import { fitnessRank } from '../player/skills';

const REP_CYCLE_SECONDS = 2.4;
const LAST_REP_SLOW_FACTOR = 1.6;

/**
 * Počet opakování odvodíme ze skutečných bodů Síly (stejná škála jako trénink) a energie 0–100.
 * Úplně vyčerpaný hráč nezačne další sérii; žádná dovednost neodemkne nářadí.
 */
export function fitnessSetReps(strengthPoints: number, energyPercent: number): number {
  const strength = Number.isFinite(strengthPoints) ? Math.max(0, strengthPoints) : 0;
  const energy = Number.isFinite(energyPercent) ? Math.max(0, Math.min(100, energyPercent)) : 0;
  if (!energy) return 0;
  return Math.max(0, Math.round((2 + fitnessRank(strength)) * energy / 100));
}

/** Poslední opakování zpomalí, jak se blíží vyčerpání. */
export function repetitionDuration(index: number, total: number): number {
  return REP_CYCLE_SECONDS * (total > 0 && index === total - 1 ? LAST_REP_SLOW_FACTOR : 1);
}
