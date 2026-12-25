import type { ServiceSite } from '../data/services';
import type { IncidentKind, IncidentRole } from './wanted';

export type IncidentSeverity = 'minor' | 'ordinary' | 'serious';
export type CaseDisposition = 'explanation' | 'fine' | 'hearing' | 'court';
export type CaseStage = 'street' | 'transporting' | 'detained' | 'decision' | 'prison';
export type CaseDecision = 'explanation' | 'fine' | 'community-service' | 'probation' | 'prison';

export const POLICE_CUSTODY_LIMIT_MS = 24 * 60 * 60 * 1000;
export const CUSTODY_DURATION_MS: Readonly<Record<IncidentSeverity, number>> = { minor: 2 * 60_000, ordinary: 5 * 60_000, serious: 10 * 60_000 };
export const RECORD_WINDOW_MONTHS = 12;
/** Zkušební doba podmínky: zákon dovoluje jeden rok až pět let (§ 82 trestního zákoníku). */
export const PROBATION_MONTHS = 12;
/** Trest odnětí svobody do jednoho roku se zahlazuje po třech letech (§ 105 trestního zákoníku). */
export const PRISON_EXPUNGE_MONTHS = 36;
/** Délku vězení vlastník zatím neurčil; platí strop cely, tedy 10 minut. */
export const PRISON_MS = 10 * 60_000;
export const PRISON_SITE_ID = 'prison/pankrac';
/** Prací a úklidem jde zkrátit nejvýš 40 % doby. */
export const MAX_WORK_SHARE = 0.4;

export interface RecordEntry { at: number; offence: IncidentKind; outcome: 'fine' | 'service' | 'probation' | 'prison'; amount?: number }

export interface StreetFightReport {
  wantedLevel: number;
  severity: IncidentSeverity;
  role?: IncidentRole;
  offence?: IncidentKind;
  /** neuposlechl výzvu hlídky a utíkal */
  fled?: boolean;
}

export interface CustodyCase {
  id: string;
  stage: CaseStage;
  wantedLevel: number;
  severity: IncidentSeverity;
  repeated: boolean;
  disposition: CaseDisposition;
  startedAt: number;
  releaseAt: number;
  legalDeadline: number;
  stationId: string;
  offence?: IncidentKind;
  fled?: true;
  /** omluvu u hlídky jde zkusit jednou */
  talked?: true;
  /** odpracovaný čas v ms */
  worked?: number;
}

/** A small additive save record. The durable copy is stored outside the position save. */
export interface CustodyState {
  v: 1;
  revision: number;
  recordUntil: number | null;
  active: CustodyCase | null;
  communityServiceDue: boolean;
  /** vyřízené věci, nejnovější na konci; starší uložení pole nemá */
  entries?: RecordEntry[];
  probationUntil?: number;
}

export const EMPTY_CUSTODY_STATE: CustodyState = {
  v: 1,
  revision: 0,
  recordUntil: null,
  active: null,
  communityServiceDue: false,
};

const SEVERITIES: readonly IncidentSeverity[] = ['minor', 'ordinary', 'serious'];
const DISPOSITIONS: readonly CaseDisposition[] = ['explanation', 'fine', 'hearing', 'court'];
const STAGES: readonly CaseStage[] = ['street', 'transporting', 'detained', 'decision', 'prison'];
const OFFENCES: readonly IncidentKind[] = ['brawl', 'traffic', 'evade', 'race'];
const OUTCOMES: readonly RecordEntry['outcome'][] = ['fine', 'service', 'probation', 'prison'];
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function dispositionFor(severity: IncidentSeverity, repeated: boolean): CaseDisposition {
  if (repeated || severity === 'serious') return 'hearing';
  return severity === 'ordinary' ? 'fine' : 'explanation';
}

/** The game shortens processing, while the separate legalDeadline is an absolute 24-hour safety cap. */
export function custodyDurationMs(severity: IncidentSeverity, repeated: boolean): number {
  return CUSTODY_DURATION_MS[repeated ? 'serious' : severity];
}

/** Add calendar months (not a fixed number of days), clamping at the last day of the target month. */
export function addUtcMonths(at: number, months: number): number {
  const date = new Date(at);
  const day = date.getUTCDate();
  const targetMonth = date.getUTCMonth() + months;
  date.setUTCDate(1);
  date.setUTCMonth(targetMonth);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.getTime();
}

/** Tresty za rvačku v posledních dvanácti měsících; domluva se nepočítá. */
export function priorBrawls(state: CustodyState, now: number): number {
  return (state.entries ?? []).filter(e => e.offence === 'brawl' && addUtcMonths(e.at, RECORD_WINDOW_MONTHS) > now).length;
}

/** Bezúhonnost: bez trestu v posledním roce, bez podmínky, prací k odpracování a nezahlazeného vězení. */
export function isClean(state: CustodyState, now: number): boolean {
  return !state.active && !state.communityServiceDue && !(state.recordUntil !== null && now < state.recordUntil)
    && !(state.probationUntil !== undefined && now < state.probationUntil)
    && !(state.entries ?? []).some(e => e.outcome === 'prison' && addUtcMonths(e.at, PRISON_EXPUNGE_MONTHS) > now);
}

/** Kdo se znovu porve v podmínce, jde do vězení; jinak soud uloží podmínku nebo obecně prospěšné práce. */
export function courtVerdict(state: CustodyState, now: number): 'prison' | 'probation' {
  return onProbation(state, now) ? 'prison' : 'probation';
}

function onProbation(state: CustodyState, now: number): boolean {
  return state.probationUntil !== undefined && now < state.probationUntil;
}

/** Omluva: přesvědčivost roste s výmluvností 0–1, štěstí je pevné podle případu, aby nešla opakovat načtením. */
export function apologyAccepted(active: Pick<CustodyCase, 'id' | 'repeated' | 'fled'>, speech: number): boolean {
  if (active.repeated || active.fled) return false;
  let h = 0x811c9dc5;
  for (let i = 0; i < active.id.length; i++) h = Math.imul(h ^ active.id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) % 100 < 35 + 50 * Math.min(1, Math.max(0, speech));
}

/** Práce a úklid zkracují jen běžící zajištění nebo trest, dohromady nejvýš o `MAX_WORK_SHARE`. */
export function shortenTerm(state: CustodyState, ms: number, now: number): CustodyState {
  const active = state.active;
  if (!active || (active.stage !== 'detained' && active.stage !== 'prison') || !(ms > 0)) return state;
  const worked = active.worked ?? 0, total = active.releaseAt + worked - active.startedAt;
  const cut = Math.min(ms, total * MAX_WORK_SHARE - worked, active.releaseAt - now);
  if (cut <= 0) return state;
  return { ...state, revision: state.revision + 1, active: { ...active, worked: worked + cut, releaseAt: active.releaseAt - cut } };
}

/** Pachatele zjistili ze záznamu: rozhodnutí o pokutě přijde bez zadržení. */
export function postalFine(state: CustodyState, offence: IncidentKind, amount: number, now: number): CustodyState {
  return { ...state, revision: state.revision + 1, recordUntil: addUtcMonths(now, RECORD_WINDOW_MONTHS),
    entries: [...state.entries ?? [], { at: now, offence, outcome: 'fine' as const, amount }].slice(-20) };
}

export function createCustodyCase(
  report: StreetFightReport,
  state: CustodyState,
  now: number,
  stationId = '',
): CustodyCase {
  const maximum = report.role === 'defender' ? 3 : 4;
  const wantedLevel = Math.min(maximum, Math.max(0, Math.floor(Number.isFinite(report.wantedLevel) ? report.wantedLevel : 0)));
  const repeated = state.recordUntil !== null && now < state.recordUntil;
  // Závod, útěk ani dopravní přestupek nejsou trestný čin: soud řeší jen rvačky.
  const brawl = (report.offence ?? 'brawl') === 'brawl';
  const court = brawl && report.role !== 'defender' && (priorBrawls(state, now) >= 2 || onProbation(state, now));
  const detention = wantedLevel >= 4 || court;
  const legalDeadline = now + POLICE_CUSTODY_LIMIT_MS;
  return {
    id: `incident-${Math.trunc(now)}-${state.revision + 1}`,
    stage: detention ? 'transporting' : 'street',
    wantedLevel,
    severity: report.severity,
    repeated,
    disposition: court || (brawl && detention && report.severity === 'serious') ? 'court' : dispositionFor(report.severity, repeated),
    startedAt: now,
    releaseAt: detention ? Math.min(now + custodyDurationMs(report.severity, repeated), legalDeadline) : now,
    legalDeadline,
    stationId,
    ...(report.offence ? { offence: report.offence } : {}),
    ...(report.fled ? { fled: true as const } : {}),
  };
}

export function nearestPoliceSite(
  sites: readonly ServiceSite[],
  at: { x: number; z: number },
): (ServiceSite & { kind: 'police' }) | null {
  let best: (ServiceSite & { kind: 'police' }) | null = null;
  let bestDistance = Infinity;
  for (const site of sites) {
    if (site.kind !== 'police' || !Array.isArray(site.door) || site.door.length < 2 ||
        !Number.isFinite(site.door[0]) || !Number.isFinite(site.door[1]) ||
        !Number.isFinite(at.x) || !Number.isFinite(at.z)) continue;
    const distance = Math.hypot(site.door[0] - at.x, site.door[1] - at.z);
    if (distance < bestDistance || (distance === bestDistance && site.id < (best?.id ?? '\uffff'))) {
      best = site as ServiceSite & { kind: 'police' };
      bestDistance = distance;
    }
  }
  return best;
}

function readCase(raw: unknown): CustodyCase | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || raw.id.length > 100 ||
      !STAGES.includes(raw.stage as CaseStage) || !Number.isInteger(raw.wantedLevel) ||
      (raw.wantedLevel as number) < 0 || (raw.wantedLevel as number) > 4 ||
      !SEVERITIES.includes(raw.severity as IncidentSeverity) ||
      typeof raw.repeated !== 'boolean' || !DISPOSITIONS.includes(raw.disposition as CaseDisposition) ||
      !finite(raw.startedAt) || !finite(raw.releaseAt) || !finite(raw.legalDeadline) ||
      raw.startedAt < 0 || raw.releaseAt < raw.startedAt || raw.legalDeadline < raw.startedAt ||
      raw.releaseAt > raw.legalDeadline || typeof raw.stationId !== 'string' || raw.stationId.length > 100) return null;
  return {
    id: raw.id,
    stage: raw.stage as CaseStage,
    wantedLevel: raw.wantedLevel as number,
    severity: raw.severity as IncidentSeverity,
    repeated: raw.repeated,
    disposition: raw.disposition as CaseDisposition,
    startedAt: raw.startedAt,
    releaseAt: Math.min(raw.releaseAt, raw.startedAt + CUSTODY_DURATION_MS.serious),
    legalDeadline: raw.legalDeadline,
    stationId: raw.stationId,
    ...(OFFENCES.includes(raw.offence as IncidentKind) ? { offence: raw.offence as IncidentKind } : {}),
    ...(raw.fled === true ? { fled: true as const } : {}),
    ...(raw.talked === true ? { talked: true as const } : {}),
    ...(finite(raw.worked) && raw.worked > 0 ? { worked: raw.worked } : {}),
  };
}

export function readCustodyState(raw: unknown): CustodyState | null {
  if (!isObject(raw) || raw.v !== 1 || !Number.isSafeInteger(raw.revision) ||
      (raw.revision as number) < 0 ||
      !(raw.recordUntil === null || (finite(raw.recordUntil) && raw.recordUntil >= 0)) ||
      typeof raw.communityServiceDue !== 'boolean') return null;
  const active = raw.active === null ? null : readCase(raw.active);
  if (raw.active !== null && active === null) return null;
  return {
    v: 1,
    revision: raw.revision as number,
    recordUntil: raw.recordUntil as number | null,
    active,
    communityServiceDue: raw.communityServiceDue,
    ...(Array.isArray(raw.entries) ? { entries: raw.entries.map(readEntry).filter(e => e !== null).slice(-20) } : {}),
    ...(finite(raw.probationUntil) ? { probationUntil: raw.probationUntil } : {}),
  };
}

function readEntry(raw: unknown): RecordEntry | null {
  if (!isObject(raw) || !finite(raw.at) || !OFFENCES.includes(raw.offence as IncidentKind) || !OUTCOMES.includes(raw.outcome as RecordEntry['outcome'])) return null;
  return { at: raw.at, offence: raw.offence as IncidentKind, outcome: raw.outcome as RecordEntry['outcome'],
    ...(finite(raw.amount) ? { amount: raw.amount } : {}) };
}

/** Osvědčení v podmínce a uplynutí lhůt záznam zahladí. */
function expunge(entries: RecordEntry[], probationOver: boolean, now: number): RecordEntry[] {
  const kept = entries.filter(e => !(probationOver && e.outcome === 'probation') &&
    addUtcMonths(e.at, e.outcome === 'prison' ? PRISON_EXPUNGE_MONTHS : RECORD_WINDOW_MONTHS) > now);
  return kept.length === entries.length ? entries : kept;
}

/** Current real time expires the case even when the game was closed. */
export function expireCustodyState(state: CustodyState, now: number): CustodyState {
  const recordUntil = state.recordUntil !== null && now >= state.recordUntil ? null : state.recordUntil;
  const served = state.active?.stage === 'prison' && now >= Math.min(state.active.releaseAt, state.active.legalDeadline);
  const active = served ? null : state.active && state.active.stage !== 'prison' && state.active.stage !== 'street' && state.active.stage !== 'decision' && now >= Math.min(state.active.releaseAt, state.active.legalDeadline)
    ? { ...state.active, stage: 'decision' as const }
    : state.active;
  const probationOver = state.probationUntil !== undefined && now >= state.probationUntil;
  const entries = state.entries && expunge(state.entries, probationOver, now);
  if (recordUntil === state.recordUntil && active === state.active && !probationOver && entries === state.entries) return state;
  const { probationUntil: _until, ...rest } = state;
  return { ...(probationOver ? rest : state), revision: state.revision + 1, recordUntil, active, ...(entries ? { entries } : {}) };
}

/** The durable ledger wins ties; an older position can never roll a newer term or record back. */
export function mergeCustodyStates(saved: CustodyState | null, durable: CustodyState | null): CustodyState {
  if (!saved && !durable) return { ...EMPTY_CUSTODY_STATE };
  if (!saved) return durable!;
  if (!durable) return saved;
  return durable.revision >= saved.revision ? durable : saved;
}

export function decideCustodyCase(state: CustodyState, decision: CaseDecision, now: number, amount = 0): CustodyState {
  const active = state.active;
  const record = active?.stage === 'street' && decision === 'explanation'
    ? state.recordUntil
    : addUtcMonths(now, RECORD_WINDOW_MONTHS);
  const { worked: _worked, ...sentenced } = active ?? {} as CustodyCase;
  const outcome = decision === 'community-service' ? 'service' as const : decision === 'explanation' ? null : decision;
  const offence = active?.offence ?? 'brawl';
  return {
    ...state,
    revision: state.revision + 1,
    recordUntil: record,
    active: decision === 'prison' && active ? { ...sentenced, stage: 'prison' as const, stationId: PRISON_SITE_ID,
      startedAt: now, releaseAt: now + PRISON_MS, legalDeadline: now + POLICE_CUSTODY_LIMIT_MS } : null,
    communityServiceDue: state.communityServiceDue || decision === 'community-service',
    ...(outcome ? { entries: [...state.entries ?? [], { at: now, offence, outcome, ...(amount > 0 ? { amount } : {}) }].slice(-20) } : {}),
    ...(decision === 'probation' ? { probationUntil: addUtcMonths(now, PROBATION_MONTHS) } : {}),
  };
}

export function markCommunityServiceDone(state: CustodyState): CustodyState {
  if (!state.communityServiceDue) return state;
  return { ...state, revision: state.revision + 1, communityServiceDue: false };
}
