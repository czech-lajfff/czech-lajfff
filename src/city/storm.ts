// Bouřka: kdy a jak daleko udeří blesk, průběh záblesku a zpoždění a hlasitost hromu (čistá logika).

/** rychlost zvuku v m/s */
const SOUND = 340;

export interface Strike {
  /** vzdálenost v metrech */
  dist: number;
  /** azimut v radiánech (směr x = cos, z = sin) */
  az: number;
  /** tvar blesku 0–1 */
  seed: number;
}

/** pauza do dalšího blesku v sekundách (silná bouřka kolem 15 s) */
export const strikeGap = (rnd: () => number): number => 6 + rnd() * rnd() * 36;

/** blesk 0,6–9 km daleko, bližší jsou vzácnější */
export const nextStrike = (rnd: () => number): Strike => ({ dist: 600 + Math.sqrt(rnd()) * 8400, az: rnd() * Math.PI * 2, seed: rnd() });

/** jas záblesku 0–1 v čase od úderu: rychlý nástup, pohasnutí a jeden slabší dozvuk (nejvýš dva záblesky za sekundu) */
export function flashAt(t: number): number {
  if (t < 0 || t > 1) return 0;
  const pulse = (t0: number, k: number) => (t < t0 ? 0 : Math.min(1, (t - t0) / 0.03) * Math.exp(-(t - t0) * k));
  return Math.min(1, pulse(0, 9) + pulse(0.34, 7) * 0.5);
}

/** blízký blesk ozáří celé město, vzdálený jen mraky */
export const flashPower = (dist: number): number => 1 / (1 + (dist / 2500) ** 2);

export const thunderDelay = (dist: number): number => dist / SOUND;
/** hlasitost 0–1 a délka dunění v sekundách */
export const thunderGain = (dist: number): number => Math.min(1, 1 / (0.6 + dist / 1800));
export const thunderLength = (dist: number): number => 3 + Math.min(6, dist / 1500);
