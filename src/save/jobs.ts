import { ratingKinds, type RatingBook } from '../missions/rating';
import type { MaintenanceSave } from './maintenanceSave';
import { courierStats, type CourierStats } from './courierStats';
import type { GuideSave } from '../missions/guideLogic';
import { readShift, type InspectorShift } from '../transit/inspectorLogic';
import { readDuty, type Duty } from '../missions/serviceDutyLogic';
import { readCourierRun, type CourierRun } from './courierRun';
import { readTaxiRide, type TaxiRide } from './taxiRide';
import { readTaxi, type TaxiSave } from '../activities/taxiDutyLogic';
import { readEmployment, type Employment } from '../activities/workPlan';

export type RoadJobKind = 'taxi' | 'courier' | 'ambulance';

/** Práce, po níž může v uložení zůstat stopa přerušení. */
const interruptible = ['taxi', 'courier', 'ambulance', 'fire', 'police', 'technical', 'waste'] as const;
export type InterruptedKind = typeof interruptible[number];

export interface Jobs {
  version: 1;
  ratings: RatingBook;
  maintenance?: MaintenanceSave;
  stats: { taxi: { completed: number; earned: number; lastStars: number }; courier: CourierStats };
  interrupted: { kind: InterruptedKind; id: string; step: number } | null;
  guide?: GuideSave;
  /** rozdělaná směna revizora */
  inspector?: InspectorShift;
  /** rozdělaná dávka kurýra */
  courierRun?: CourierRun;
  /** průkaz a směna taxikáře v Real life (#198) */
  taxi?: TaxiSave;
  taxiRide?: TaxiRide;
  /** stálý úvazek (#201) */
  employment?: Employment;
  /** rozdělaná placená služba hasičů, záchranky nebo policie */
  duty?: Duty;
}

const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const count = (v: unknown): number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0;

/** Stopa výjezdu je pouze informační. Nepřenáší cíl, odměnu ani oprávnění k výplatě. */
export function sanitizeJobs(value: unknown, legacy: Record<string, unknown> = {}): Jobs {
  const jobs = record(value), stats = record(jobs.stats), taxi = record(stats.taxi), i = record(jobs.interrupted);
  const maxStep = i.kind === 'courier' ? 3 : i.kind === 'taxi' ? 4 : 15; // složky mají cílů víc podle případu
  let interrupted: Jobs['interrupted'] = interruptible.includes(i.kind as InterruptedKind) &&
    typeof i.id === 'string' && i.id.length > 0 && i.id.length <= 64 &&
    typeof i.step === 'number' && Number.isInteger(i.step) && i.step >= 0 && i.step <= maxStep
    ? { kind: i.kind as InterruptedKind, id: i.id, step: i.step } : null;
  const ratings: RatingBook = {}, raw = record(jobs.ratings);
  for (const kind of ratingKinds) {
    if (!raw[kind]) continue;
    const r = record(raw[kind]);
    const completed = count(r.completed), c = record(r.career);
    const recent = Array.isArray(c.recent) ? c.recent.slice(-5).filter((v): v is number => count(v) >= 1 && count(v) <= 5) : [];
    const cancelled = count(r.cancelled);
    ratings[kind] = { completed, ...(cancelled ? { cancelled } : {}), stars: count(r.stars), pay: count(r.pay), tips: count(r.tips),
      ...(r.career ? { career: { recent, senior: completed >= 15 && c.senior === true,
        bestPay: count(c.bestPay), bestStars: Math.min(5, count(c.bestStars)) } } : {}) };
  }
  const inspector = readShift(jobs.inspector), employment = readEmployment(jobs.employment), duty = readDuty(jobs.duty), courierRun = readCourierRun(jobs.courierRun), taxiDuty = readTaxi(jobs.taxi);
  // Novější uložení s rozvozem stopu přerušení neobsahují. Když rozvoz nejde přečíst, hráč se to dozví.
  if (!interrupted && jobs.courierRun != null && !courierRun) interrupted = { kind: 'courier', id: 'courier', step: 0 };
  const taxiRide = !courierRun && !duty ? readTaxiRide(jobs.taxiRide) : undefined;
  // Starší verze uvidí jen původní stopu přerušení. Při obnově jízdy ji nehlásíme.
  if (taxiRide && interrupted?.kind === 'taxi') interrupted = null;
  if (!interrupted && jobs.taxiRide != null && !taxiRide) interrupted = { kind: 'taxi', id: 'taxi', step: 0 };
  return { version: 1, ratings, ...(taxiRide ? { taxiRide } : {}), ...(inspector ? { inspector } : {}), ...(employment ? { employment } : {}), ...(duty ? { duty } : {}), ...(courierRun ? { courierRun } : {}), ...(taxiDuty ? { taxi: taxiDuty } : {}), stats: { taxi: { completed: count(taxi.completed), earned: count(taxi.earned),
    lastStars: Math.min(5, count(taxi.lastStars)) },
    courier: courierStats(stats.courier ?? legacy.courier) }, interrupted };
}
