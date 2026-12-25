// Co z energie a alkoholu plyne pro postavu (#257): strop energie, způsobilost k práci, usnutí vyčerpáním a kolaps.
// Čistá logika bez světa a UI; čísla, zdroje a odhady popisuje docs/POTREBY.md.
import { drivingBanned, hangover, type Alcohol } from './alcohol';

/** Kocovina nedovolí plný výkon: při nejsilnější zbývá nejvýš 60 % energie. Zásobu energie nemění, jen její využití. */
export const energyCeiling = (alcohol: Alcohol) => 100 - 40 * hangover(alcohol);
export const usableEnergy = (level: number, alcohol: Alcohol) => Math.min(level, energyCeiling(alcohol));

/** Pod touto energií přicházejí mikrospánky, postava nenastoupí na směnu. */
export const EXHAUSTED = 10;

export type Unfit = 'condition.workDrunk' | 'condition.workTired';
/** Důvod, proč postava nesmí nastoupit do práce (klíč do t()), nebo null. */
export function fitForWork(energy: { level: number }, alcohol: Alcohol): Unfit | null {
  // Pod vlivem alkoholu nesmí zaměstnanec na pracoviště vstoupit: zákoník práce § 106 odst. 4 písm. e).
  if (drivingBanned(alcohol)) return 'condition.workDrunk';
  return energy.level < EXHAUSTED ? 'condition.workTired' : null;
}

/** Zjevná opilost: od této hladiny obsluha další alkohol nenalije. */
export const VISIBLY_DRUNK = 1.5;
export const refuseDrink = (alcohol: Alcohol) => alcohol.level >= VISIBLY_DRUNK;

/** Kolaps a převoz na záchytnou stanici, za jedno pití nejvýš jednou. */
export const COLLAPSE = 2.5;
export const collapses = (alcohol: Alcohol) => alcohol.level >= COLLAPSE && !alcohol.detox;

/** Kdo je úplně vyčerpaný, usne po minutě bdění; po probuzení ho spánek zase chvíli nechá. */
export const DOZE_AFTER_SECONDS = 60;
export class Exhaustion {
  private awake = 0;
  /** true právě v okamžiku usnutí; dt v sekundách simulace, canSleep = postava stojí venku a nic ji nedrží */
  update(level: number, canSleep: boolean, dt: number): 'warn' | 'sleep' | null {
    if (level > 0) { if (level >= 1) this.awake = 0; return null; }
    if (!canSleep || !(dt > 0)) return null;
    const first = this.awake === 0;
    this.awake += dt;
    if (this.awake >= DOZE_AFTER_SECONDS) { this.awake = 0; return 'sleep'; }
    return first ? 'warn' : null;
  }
}
