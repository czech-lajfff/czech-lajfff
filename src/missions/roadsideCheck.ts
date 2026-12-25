import { mulberry32 } from '../core/util';
import type { TKey } from '../i18n';

/** Co má hlídka s řidičem udělat. */
export type CheckDecision = 'release' | 'warn' | 'fine' | 'report';
type Stage = 'seen' | 'records' | 'breath';

export interface CheckCase {
  readonly id: string;
  /** kde se porušení ukáže: ještě před zastavením, v evidenci, nebo při dechové zkoušce */
  readonly stage: Stage | null;
  readonly finding: TKey | null;
  readonly weight: number;
  /** přiměřená rozhodnutí; první je nejvhodnější */
  readonly right: readonly CheckDecision[];
  /** rozpětí pokuty příkazem na místě v Kč (§ 125c odst. 7 zákona č. 361/2000 Sb.) */
  readonly fine?: readonly [number, number];
  /** řidič nesmí pokračovat; vůz převezme někdo jiný */
  readonly stopsDriver?: boolean;
}

/**
 * Smyšlené silniční kontroly. Rozpětí pokut platí ve znění účinném od 1. 1. 2026 (docs/MISSION-POLICE.md).
 * Většina řidičů je v pořádku; podíly porušení jsou herní, ne statistika.
 */
export const CHECK_CASES: readonly CheckCase[] = [
  { id: 'clean', stage: null, finding: null, weight: 44, right: ['release'] },
  { id: 'lights', stage: 'seen', finding: 'police.find.lights', weight: 12, right: ['warn', 'fine'], fine: [200, 1500] },
  { id: 'belt', stage: 'seen', finding: 'police.find.belt', weight: 10, right: ['fine'], fine: [1500, 2000] },
  { id: 'phone', stage: 'seen', finding: 'police.find.phone', weight: 10, right: ['fine'], fine: [2500, 3500] },
  { id: 'speed', stage: 'seen', finding: 'police.find.speed', weight: 8, right: ['fine'], fine: [1500, 2000] },
  { id: 'speedHigh', stage: 'seen', finding: 'police.find.speedHigh', weight: 5, right: ['fine'], fine: [2500, 3500] },
  { id: 'licence', stage: 'records', finding: 'police.find.licence', weight: 5, right: ['report'], stopsDriver: true },
  { id: 'alcohol', stage: 'breath', finding: 'police.find.alcohol', weight: 6, right: ['report'], stopsDriver: true },
];

export interface RoadsideCheck { readonly kind: CheckCase; readonly fine: number }

/** Stejné semínko dá stejného řidiče. */
export function roadsideCheck(seed: number): RoadsideCheck {
  const rand = mulberry32(seed >>> 0);
  let left = rand() * CHECK_CASES.reduce((sum, c) => sum + c.weight, 0);
  const kind = CHECK_CASES.find(c => (left -= c.weight) < 0) ?? CHECK_CASES[0];
  const [low, high] = kind.fine ?? [0, 0];
  return { kind, fine: Math.round((low + rand() * (high - low)) / 100) * 100 };
}

export type Verdict = 'right' | 'mild' | 'noGrounds' | 'notOnSpot';

/** Posouzení rozhodnutí; chybné neprojde a hlídka volí znovu. */
export function judgeCheck(kind: CheckCase, decision: CheckDecision): Verdict {
  if (kind.right.includes(decision)) return 'right';
  if (!kind.finding) return 'noGrounds';
  return decision === 'fine' && !kind.fine ? 'notOnSpot' : decision === 'report' ? 'noGrounds' : 'mild';
}

/** Průměrný služební příjem Policie ČR 2024: 56 308 Kč/měs. / 174 h ≈ 324 Kč/h (docs/ECONOMY.md). */
export const POLICE_HOURLY_RATE = 324;
/** Úkon bez konce nevydělává dál: nejvýš půlhodina na jeden případ. */
export const MAX_PAID_SECONDS = 1800;

export function policePay(seconds: number): number {
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(POLICE_HOURLY_RATE * Math.min(seconds, MAX_PAID_SECONDS) / 3600) : 0;
}
