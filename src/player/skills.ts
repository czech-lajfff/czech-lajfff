export type Activity = 'run' | 'swim' | 'cycle';
/** Dovednosti, které rostou jen prací a jízdou; po pauze neubývají a chybějící pole znamená nulu. */
export const PRACTICES = ['swimming', 'driving', 'piloting', 'agility', 'speech', 'firstAid'] as const;
export type Practice = typeof PRACTICES[number];
export interface Skills extends Partial<Record<Practice, number>> {
  fitness: number; strength: number; boxing: number; decayAt?: number; recoveredAt?: number;
}

// Ukládáme tréninkovou vzdálenost v ekvivalentních metrech běhu, ne zaokrouhlenou úroveň.
// Každá další úroveň vyžaduje delší trénink: 5, 15, 25, … km navíc.
const WEIGHT = { run: 1, swim: 4, cycle: 0.25 };
const BASE = 5000;
const CAP = BASE * 9 ** 2;

export function sanitizeSkills(raw: unknown): Skills {
  const value = (k: keyof Skills) => {
    const x = (raw as Partial<Skills> | null)?.[k];
    return typeof x === 'number' && Number.isFinite(x) ? Math.min(CAP, Math.max(0, x)) : 0;
  };
  const s = raw as Partial<Skills> | null;
  const stamp = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const practices: Partial<Record<Practice, number>> = {};
  for (const k of PRACTICES) if (value(k) > 0) practices[k] = value(k);
  return { ...practices, ...(stamp(s?.decayAt) ? { decayAt:s.decayAt } : {}),
    ...(stamp(s?.recoveredAt) ? { recoveredAt:s.recoveredAt } : {}), fitness:value('fitness'), strength:value('strength'), boxing:value('boxing') };
}

export function trainFitness(points: number, activity: Activity, metres: number, godMode: boolean): number {
  return godMode || !Number.isFinite(metres) || metres <= 0 ? points : Math.min(CAP, points + metres * WEIGHT[activity]);
}

/** Body jedné dovednosti; stejná křivka 1–10 a strop jako u kondice, takže další úroveň stojí víc než předchozí. */
export function practise(s: Skills, skill: Practice | 'strength', points: number, godMode: boolean): Skills {
  if (godMode || !Number.isFinite(points) || points <= 0) return s;
  const before = s[skill] ?? 0, after = Math.min(CAP, before + points);
  return after === before ? s : { ...s, [skill]: after };
}

/** 0 na první a 1 na nejvyšší úrovni; účinky dovedností se počítají odtud. */
export const mastery = (points: number | undefined): number =>
  Math.min(1, Math.max(0, (fitnessRank(Math.max(0, points ?? 0)) - 1) / 9));

export const fitnessRank = (points: number) => 1 + Math.sqrt(points / BASE);
export const fitnessLevel = (points: number) => Math.floor(fitnessRank(points));

export function staminaRate(level: number, sprint: boolean): number {
  const progress = (level - 1) / 9;
  return sprint ? -0.12 / (1 + progress) : 0.18 * (1 + progress / 2);
}

/**
 * Sustained fitness-swimmer speed (m/s), roughly 2:52 to 1:42 per 100 m; stamina and training adjust pace.
 * Technika (`swimming`) přidá nejvýš 0,2 m/s: trénovaný amatér zaplave 100 m asi za 1:24.
 */
export function swimSpeed(points: number, stamina: number, technique = 0): number {
  const rank = Math.min(10, Math.max(1, fitnessRank(points)));
  const endurance = Math.min(1, Math.max(0, Number.isFinite(stamina) ? stamina : 0));
  return (0.58 + (rank - 1) * 0.045 + mastery(technique) * 0.2) * (0.55 + 0.45 * endurance);
}

/** Fitness uses the sprint scale to reduce swim fatigue; cold water still drains at least half the base rate. */
export function swimFatigueFactor(points: number): number {
  return Math.max(0.5, Math.min(1, -staminaRate(fitnessRank(points), true) / 0.12));
}

/** Natočení kol na kluzku reaguje u zkušeného řidiče klidněji; přilnavost ani rychlost dovednost nemění. */
export function steeringCalm(steerGrip: number, driving: number | undefined): number {
  const base = Math.max(0.35, Math.min(1, steerGrip));
  return base + (1 - base) * 0.5 * mastery(driving);
}

/** Zkušený pilot vyrovná až 60 % kývání v poryvech; vítr letadlo snáší stejně. */
export const turbulenceFelt = (piloting: number | undefined): number => 1 - 0.6 * mastery(piloting);
