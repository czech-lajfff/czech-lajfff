import type { Offence } from './trafficOffences';

/** Herní paušály v Kč, zjednodušené z aktuálních pásem zákona č. 361/2000 Sb. */
const FIXED_FINE: Partial<Record<Offence, number>> = {
  red: 4500,
  wrongWay: 1000,
  sidewalk: 1000,
  pedestrian: 1000,
};

/** Herní částka za jedno zjištěné překročení rychlosti (pásma z `speedBand`). */
export function trafficFine(kind: Offence, band: number): number {
  if (kind !== 'speed') return FIXED_FINE[kind] ?? 0;
  return band === 1 ? 500 : band === 2 ? 1500 : band === 3 ? 2500 : band === 4 ? 7000 : 0;
}

export interface FineDecision {
  /** První zaznamenaný přestupek v režimu s pokutami je pouze upozornění. */
  firstWarning: boolean;
  firstWarningUsed: true;
  fineKc: number;
}

/** Účtovací politika je čistá logika; opakované vzorky jednoho přestupku odfiltruje `Offences`. */
export function accountTrafficOffence(firstWarningUsed: boolean, kind: Offence, band: number): FineDecision {
  if (!firstWarningUsed) return { firstWarning: true, firstWarningUsed: true, fineKc: 0 };
  return { firstWarning: false, firstWarningUsed: true, fineKc: trafficFine(kind, band) };
}
