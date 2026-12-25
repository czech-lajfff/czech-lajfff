import { FOOD_PRICES } from '../activities/foodPrices';
import type { ActiveAutoBlock, AutoKind, AutoOpportunity } from './autoLife';
import { DAILY_BUDGETS, NATURES, type AutoDayState, type AutoEntry, type AutoPrefs, type AutoWhat, type Nature } from './autoDay';

export interface AutoDiaryEntry {
  id: string;
  fromMs: number;
  toMs: number;
  /** Konec dopočítaného úseku; dál jen plynul čas. */
  simulatedUntilMs: number;
  energyBefore: number;
  energyAfter: number;
  sleepMs: number;
  workMs: number;
  earnedCents: number;
  spentCents: number;
  meters: number;
  rides: number;
  /** postava za tu dobu nenastoupila na směnu */
  missedShift?: true;
  /** Starší záznamy události nemají, zůstávají jen součty. */
  events: AutoEntry[];
  /** Zjednodušená trasa posledního dne [x, z, …]; jen u nejnovějšího záznamu. */
  track?: number[];
}

/** Nastavení, paměť a deník samostatného života. Peníze, energie, poloha a nocleh mají jedinou podobu ve zbytku uložení. */
export interface AutoSaveState {
  version: 1;
  enabled: boolean;
  /** Souhlas platí pro tato nastavení; uložení pilotu je nemá a musí se zapnout znovu. */
  prefs?: AutoPrefs;
  cursorMs: number;
  seed: number;
  decision: number;
  spentCents: number;
  usedOpportunityIds: string[];
  active: ActiveAutoBlock | null;
  day?: Omit<AutoDayState, 'stay' | 'bed'>;
  diary: AutoDiaryEntry[];
  unreadSummaryId?: string;
  /** Uložení pilotu bylo zapnuté bez dnešních nastavení; jednou se to oznámí a dál se neukládá. */
  consentAgain?: true;
}

const KINDS = new Set<AutoKind>(['sleep', 'work', 'meal', 'walk', 'transit', 'leisure', 'wait']);
const EFFORTS = new Set(['awake', 'walk', 'run', 'swim', 'bike', 'sleep', 'nap', 'off']);
const WHATS = new Set<AutoWhat>(['sleep', 'nap', 'work', 'meal', 'breakfast', 'trip', 'visit', 'run', 'rest', 'lodging']);
export const MAX_EVENTS = 300, MAX_TRACK = 400;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const safeTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const safeInt = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function readOpportunity(raw: unknown): AutoOpportunity | undefined {
  if (!isObject(raw)) return undefined;
  const distanceMeters = raw.distanceMeters === undefined ? 0 : raw.distanceMeters;
  const energyDelta = raw.energyDelta === undefined ? 0 : raw.energyDelta;
  const costCents = raw.costCents === undefined ? 0 : raw.costCents;
  const incomeCents = raw.incomeCents === undefined ? 0 : raw.incomeCents;
  if (typeof raw.id !== 'string' || !raw.id || raw.id.length > 192
    || typeof raw.kind !== 'string' || !KINDS.has(raw.kind as AutoKind)
    || typeof raw.effort !== 'string' || !EFFORTS.has(raw.effort)
    || !safeTime(raw.availableFromMs) || !safeTime(raw.availableUntilMs)
    || raw.availableUntilMs <= raw.availableFromMs || !safeInt(raw.durationMs) || raw.durationMs < 1
    || !finite(raw.priority) || Math.abs(raw.priority) > 1_000_000
    || !safeInt(costCents) || !safeInt(incomeCents)
    || !finite(distanceMeters) || distanceMeters < 0
    || !finite(energyDelta) || Math.abs(energyDelta) > 100) return undefined;
  return {
    id: raw.id, kind: raw.kind as AutoKind, effort: raw.effort as AutoOpportunity['effort'],
    availableFromMs: raw.availableFromMs, availableUntilMs: raw.availableUntilMs,
    durationMs: raw.durationMs, priority: raw.priority,
    ...(raw.costCents === undefined ? {} : { costCents }),
    ...(raw.incomeCents === undefined ? {} : { incomeCents }),
    ...(raw.distanceMeters === undefined ? {} : { distanceMeters }),
    ...(raw.energyDelta === undefined ? {} : { energyDelta }),
  };
}

function readActive(raw: unknown): ActiveAutoBlock | null | undefined {
  if (raw === null) return null;
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 192
    || !safeTime(raw.fromMs) || !safeTime(raw.toMs) || raw.toMs <= raw.fromMs) return undefined;
  const opportunity = readOpportunity(raw.opportunity);
  if (!opportunity) return undefined;
  return { id: raw.id, fromMs: raw.fromMs, toMs: raw.toMs, opportunity };
}

const shortText = (value: unknown, max = 80): value is string => typeof value === 'string' && value.length <= max;

function readEvent(raw: unknown): AutoEntry | undefined {
  if (!isObject(raw) || !safeTime(raw.fromMs) || !safeTime(raw.toMs) || raw.toMs <= raw.fromMs
    || typeof raw.complete !== 'boolean' || typeof raw.interrupted !== 'boolean') return undefined;
  // pilot znal jen spánek v pokoji a snídani v penzionu
  const what = raw.what ?? (raw.kind === 'sleep' ? 'sleep' : raw.kind === 'meal' ? 'breakfast' : undefined);
  if (!WHATS.has(what as AutoWhat) || !(raw.place === undefined || shortText(raw.place))) return undefined;
  const { meters, moneyCents, dish, lines, stops } = raw;
  return { what: what as AutoWhat, place: (raw.place as string | undefined) ?? 'home', fromMs: raw.fromMs, toMs: raw.toMs,
    complete: raw.complete, interrupted: raw.interrupted,
    ...(safeInt(meters) ? { meters } : {}), ...(Number.isSafeInteger(moneyCents) ? { moneyCents: moneyCents as number } : {}),
    ...(typeof dish === 'string' && Object.hasOwn(FOOD_PRICES, dish) ? { dish: dish as AutoEntry['dish'] } : {}),
    ...(Array.isArray(lines) && lines.length && lines.length <= 4 && lines.every((l) => shortText(l, 8)) && Array.isArray(stops) && stops.length === 2 && stops.every((x) => shortText(x))
      ? { lines: lines as string[], stops: stops as [string, string] } : {}) };
}

function readDiaryEntry(raw: unknown): AutoDiaryEntry | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string' || raw.id.length > 192
    || !safeTime(raw.fromMs) || !safeTime(raw.toMs) || raw.toMs <= raw.fromMs
    || !safeTime(raw.simulatedUntilMs) || raw.simulatedUntilMs < raw.fromMs || raw.simulatedUntilMs > raw.toMs
    || !finite(raw.energyBefore) || raw.energyBefore < 0 || raw.energyBefore > 100
    || !finite(raw.energyAfter) || raw.energyAfter < 0 || raw.energyAfter > 100
    || !safeTime(raw.sleepMs) || raw.sleepMs > raw.toMs - raw.fromMs
    || !Array.isArray(raw.events) || raw.events.length > MAX_EVENTS) return undefined;
  const events = raw.events.map(readEvent);
  if (events.some((e) => !e)) return undefined;
  const count = (value: unknown) => safeInt(value) ? value : 0;
  const track = Array.isArray(raw.track) && raw.track.length <= MAX_TRACK && raw.track.length % 2 === 0 && raw.track.every(finite) ? raw.track as number[] : undefined;
  return { id: raw.id, fromMs: raw.fromMs, toMs: raw.toMs, simulatedUntilMs: raw.simulatedUntilMs,
    energyBefore: raw.energyBefore, energyAfter: raw.energyAfter, sleepMs: raw.sleepMs, workMs: count(raw.workMs),
    earnedCents: count(raw.earnedCents), spentCents: count(raw.spentCents), meters: count(raw.meters), rides: count(raw.rides),
    ...(raw.missedShift === true ? { missedShift: true } : {}), events: events as AutoEntry[], ...(track ? { track } : {}) };
}

export function readPrefs(raw: unknown): AutoPrefs | undefined {
  if (!isObject(raw) || !(NATURES as readonly unknown[]).includes(raw.nature) || !(DAILY_BUDGETS as readonly unknown[]).includes(raw.dailyCents)) return undefined;
  return { nature: raw.nature as Nature, dailyCents: raw.dailyCents as number, renew: raw.renew === true };
}

/** Poškozená paměť dne se zahodí; postava si naplánuje den znovu z polohy v uložení. */
function readDay(raw: unknown): AutoSaveState['day'] {
  if (!isObject(raw) || !finite(raw.x) || !finite(raw.z) || !shortText(raw.at) || !Number.isInteger(raw.day)
    || !safeInt(raw.meals) || raw.meals > 7 || !safeInt(raw.visits) || !safeTime(raw.ticketUntilMs)
    || !Array.isArray(raw.visited) || raw.visited.length > 20 || !raw.visited.every((v) => shortText(v))) return undefined;
  return { x: raw.x, z: raw.z, at: raw.at, day: raw.day as number, meals: raw.meals, visits: raw.visits, ran: raw.ran === true,
    visited: raw.visited as string[], ticketUntilMs: raw.ticketUntilMs,
    ...(shortText(raw.shift) ? { shift: raw.shift } : {}), ...(shortText(raw.missed) ? { missed: raw.missed } : {}) };
}

/** Invalid optional auto data disables only auto-mode; the rest of an older save remains loadable. */
export function readAutoSave(raw: unknown): AutoSaveState | undefined {
  if (!isObject(raw) || raw.version !== 1 || typeof raw.enabled !== 'boolean'
    || !safeTime(raw.cursorMs) || !safeInt(raw.seed) || !safeInt(raw.decision)
    || !safeInt(raw.spentCents) || !Array.isArray(raw.usedOpportunityIds)
    || raw.usedOpportunityIds.length > 1024
    || !raw.usedOpportunityIds.every((x) => typeof x === 'string' && x.length > 0 && x.length <= 192)
    || new Set(raw.usedOpportunityIds).size !== raw.usedOpportunityIds.length
    || !Array.isArray(raw.diary) || raw.diary.length > 64
    || !(raw.unreadSummaryId === undefined || raw.unreadSummaryId === null
      || (typeof raw.unreadSummaryId === 'string' && raw.unreadSummaryId.length <= 192))) return undefined;
  const active = readActive(raw.active);
  if (active === undefined || (active && (active.fromMs > raw.cursorMs || active.toMs <= raw.cursorMs))) return undefined;
  const diary = raw.diary.map(readDiaryEntry);
  if (diary.some((entry) => entry === undefined)) return undefined;
  const entries = diary as AutoDiaryEntry[];
  if (raw.unreadSummaryId && !entries.some((entry) => entry.id === raw.unreadSummaryId)) return undefined;
  const prefs = readPrefs(raw.prefs), day = readDay(raw.day);
  return {
    version: 1, enabled: raw.enabled && !!prefs, cursorMs: raw.cursorMs, seed: raw.seed,
    ...(prefs ? { prefs } : {}), ...(raw.enabled && !prefs ? { consentAgain: true as const } : {}), ...(day ? { day } : {}),
    decision: raw.decision, spentCents: raw.spentCents,
    usedOpportunityIds: [...raw.usedOpportunityIds] as string[], active,
    diary: entries,
    ...(typeof raw.unreadSummaryId === 'string' ? { unreadSummaryId: raw.unreadSummaryId } : {}),
  };
}

/** Podrobnosti drží jen nejnovější záznamy, aby uložení nerostlo; součty zůstanou 14 dní. */
export function appendAutoDiary(state: AutoSaveState, entry: AutoDiaryEntry): AutoSaveState {
  const latest = { ...entry, events: entry.events.slice(-MAX_EVENTS) };
  const old = state.diary.filter((item) => item.id !== entry.id && item.toMs >= entry.toMs - 14 * 86_400_000).slice(-63);
  let room = MAX_EVENTS - latest.events.length;
  const kept = old.reverse().map(({ track: _, ...item }) => {
    if (item.events.length <= room) { room -= item.events.length; return item; }
    room = 0;
    return { ...item, events: [] };
  }).reverse();
  return { ...state, diary: [...kept, latest], unreadSummaryId: entry.id };
}

export function markAutoDiaryRead(state: AutoSaveState, id: string): AutoSaveState {
  return state.unreadSummaryId === id ? { ...state, unreadSummaryId: undefined } : state;
}
