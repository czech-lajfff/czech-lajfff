// Poslední pětice a rekordy doplňují součty v jobs.ratings; starší součty historii nepředstírají.
import type { Rating } from './MissionRunner';
import type { RatingStats } from './rating';
import { isBicycle } from '../vehicles/bikeLogic';

export interface Career { recent: number[]; senior: boolean; bestStars: number; bestPay: number }
const CAREER_RANK_II_SHIFTS = 5;
const CAREER_RANK_III_SHIFTS = 15;
const CAREER_RANK_III_MIN_AVERAGE = 4;

export const careerRank = (row?: RatingStats) => row?.career?.senior ? 3
  : (row?.completed ?? 0) >= CAREER_RANK_II_SHIFTS ? 2 : 1;

export function advanceCareer(previous: Career | undefined, completed: number, result: Rating): Career {
  const recent = [...(previous?.recent ?? []).slice(-4), result.stars];
  return { recent, senior: !!previous?.senior || (completed >= CAREER_RANK_III_SHIFTS && recent.length === 5 &&
    recent.reduce((a,b) => a+b, 0) >= CAREER_RANK_III_MIN_AVERAGE * recent.length),
    bestStars: Math.max(previous?.bestStars ?? 0, result.stars),
    bestPay: Math.max(previous?.bestPay ?? 0, result.pay + result.tip) };
}

/** Ambulance dispatch complexity rises through a standard call, time-critical call and hospital handover. */
export const ambulanceCallTier = (rank: number): 1 | 2 | 3 => rank >= 3 ? 3 : rank >= 2 ? 2 : 1;

/** Missing-person reports require the advanced patrol experience unlocked at rank II. */
export const policeSearchUnlocked = (rank: number): boolean => rank >= 2;

export const courierVehicle = (kind: string | undefined, row?: RatingStats) =>
  isBicycle(kind) || kind === 'car' || (kind === 'van' && careerRank(row) === 3);
