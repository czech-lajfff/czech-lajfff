export const MAX_WANTED_LEVEL = 4 as const;
export const WANTED_COOLING_GRACE_SECONDS = 120;
export const WANTED_LEVEL_INTERVAL_SECONDS = 180;
const EVENT_HISTORY_LIMIT = 64;
const EVADE_SUFFIX = ':evade';

export type WantedLevel = 0 | 1 | 2 | 3 | 4;
export type ObserverKind = 'witness' | 'camera';
export type IncidentRole = 'initiator' | 'defender';

/** Druh skutku; starší volání bez druhu zůstávají při původním součtu svědků. */
export type IncidentKind = 'brawl' | 'traffic' | 'evade' | 'race';
const KINDS: readonly IncidentKind[] = ['brawl', 'traffic', 'evade', 'race'];
/** `cap` = nejvyšší stupeň po prvním skutku, `escalates` = další skutek během pátrání přidá stupeň. */
const ATTENTION: Readonly<Record<IncidentKind, { cap: number; escalates: boolean }>> = {
  brawl: { cap: 2, escalates: true },
  traffic: { cap: 1, escalates: false },
  evade: { cap: 3, escalates: true },
  race: { cap: 3, escalates: true },
};
/** Doba příjezdu hlídky po zavolání podle stupně, s; herní hodnota, skutečný dojezd bývá delší. */
export const PATROL_DELAY_SECONDS: readonly number[] = [0, 150, 120, 75, 20];

export interface IncidentObserver {
  id: string;
  kind: ObserverKind;
}

export interface WantedIncident {
  id: string;
  role: IncidentRole;
  observers: readonly IncidentObserver[];
  kind?: IncidentKind;
  /** v posledním roce už za stejný skutek padl trest */
  repeat?: boolean;
  /** někdo zavolal policii */
  called?: boolean;
  /** svědek natáčel nebo skutek zachytila kamera: pachatele jde zjistit i později */
  filmed?: boolean;
}

export interface WantedState {
  level: WantedLevel;
  /** Current pursuit visibility, not whether an old witness exists. */
  watched: boolean;
  lastObservedAt: number;
  nextDecayAt: number;
  lastUpdatedAt: number;
  /** Prevents a caller from applying one event repeatedly over several frames. */
  incidentIds: readonly string[];
  /** Role potvrzená svědkem; starší uložené stavy ji nemusí obsahovat. */
  incidentRole?: IncidentRole;
  kind?: IncidentKind;
  calledAt?: number;
  filmed?: true;
}

export function emptyWantedState(): WantedState {
  return { level: 0, watched: false, lastObservedAt: 0, nextDecayAt: 0, lastUpdatedAt: 0, incidentIds: [] };
}

/** Validates the additive wanted field in saves; damaged law data never prevents the rest of a save loading. */
export function sanitizeWantedState(value: unknown): WantedState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Partial<WantedState>;
  if (typeof raw.level !== 'number' || !Number.isFinite(raw.level)) return null;
  const time = (n: unknown): number => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
  const ids = Array.isArray(raw.incidentIds)
    ? [...new Set(raw.incidentIds.filter((id): id is string => typeof id === 'string').map(id => id.trim()).filter(Boolean).map(id => id.slice(0, 120)))].slice(-EVENT_HISTORY_LIMIT)
    : [];
  const level = Math.max(0, Math.min(MAX_WANTED_LEVEL, Math.floor(raw.level))) as WantedLevel;
  const lastObservedAt = time(raw.lastObservedAt), lastUpdatedAt = time(raw.lastUpdatedAt);
  let nextDecayAt = time(raw.nextDecayAt);
  if (level > 0 && nextDecayAt < lastObservedAt) nextDecayAt = lastObservedAt + WANTED_COOLING_GRACE_SECONDS;
  return {
    level,
    watched: level > 0 && raw.watched === true,
    lastObservedAt,
    nextDecayAt: level > 0 ? nextDecayAt : 0,
    lastUpdatedAt,
    incidentIds: ids,
    ...(level > 0 && (raw.incidentRole === 'initiator' || raw.incidentRole === 'defender') ? { incidentRole: raw.incidentRole } : {}),
    ...(level > 0 && KINDS.includes(raw.kind as IncidentKind) ? { kind: raw.kind } : {}),
    ...(level > 0 && typeof raw.calledAt === 'number' ? { calledAt: time(raw.calledAt) } : {}),
    ...(level > 0 && raw.filmed === true ? { filmed: true as const } : {}),
  };
}

function validTime(now: number): boolean {
  return Number.isFinite(now) && now >= 0;
}

function laterTime(now: number, previous: number): number {
  return Math.max(now, previous);
}

/**
 * Adds one witnessed incident to the game-only alert meter. A direct initiator
 * creates one extra point of attention compared with a defender; each distinct
 * witness or camera adds one. This is not a legal finding about self-defence.
 */
export function reportWantedIncident(state: WantedState, incident: WantedIncident, now: number): WantedState {
  if (!validTime(now) || !incident.id.trim() || state.incidentIds.includes(incident.id)) return state;
  const observers = new Set<string>();
  for (const observer of incident.observers) {
    const id = typeof observer.id === 'string' ? observer.id.trim() : '';
    if (id && (observer.kind === 'witness' || observer.kind === 'camera')) observers.add(`${observer.kind}:${id}`);
  }
  if (!observers.size) return state;

  const increment = observers.size + (incident.role === 'initiator' ? 1 : 0);
  const level = Math.min(MAX_WANTED_LEVEL, attention(state.level, increment, incident)) as WantedLevel;
  const at = laterTime(now, state.lastUpdatedAt);
  return {
    ...state,
    level,
    watched: true,
    lastObservedAt: at,
    nextDecayAt: at + WANTED_COOLING_GRACE_SECONDS,
    lastUpdatedAt: at,
    incidentIds: [...state.incidentIds, incident.id].slice(-EVENT_HISTORY_LIMIT),
    incidentRole: state.level > 0 && state.incidentRole === 'initiator' ? 'initiator' : incident.role,
    ...(incident.kind && overrides(incident.kind, state.kind) ? { kind: incident.kind } : {}),
    ...(incident.called && state.calledAt === undefined ? { calledAt: at } : {}),
    ...(incident.filmed ? { filmed: true as const } : {}),
  };
}

/** Závažnější skutek určuje řízení: rvačku nepřepíše závod ani dopravní přestupek, útěk nepřepíše nic. */
function overrides(next: IncidentKind, current: IncidentKind | undefined): boolean {
  return !current || next === 'brawl' || (next === 'race' && current !== 'brawl');
}

function attention(level: number, increment: number, { kind, repeat }: WantedIncident): number {
  if (!kind) return level + increment;
  const rule = ATTENTION[kind];
  return Math.max(Math.min(rule.cap + (repeat ? 1 : 0), increment), level + (rule.escalates ? 1 : 0));
}

/** Skutek, kvůli kterému se pátrá. Útěk a převlečení k němu jen přidávají záznam, nový případ nezakládají. */
export function caseIncident(state: Pick<WantedState, 'incidentIds'>): string | null {
  for (let i = state.incidentIds.length - 1; i >= 0; i--) {
    const id = state.incidentIds[i];
    if (id !== 'disguise' && !id.endsWith(EVADE_SUFFIX)) return id;
  }
  return state.incidentIds.at(-1) ?? null;
}

/** Útěk před výzvou hlídky v daném případu; opakované hlášení téhož útěku nic nezmění. */
export function evadeIncident(id: string): WantedIncident {
  return { id: `${id}${EVADE_SUFFIX}`, role: 'initiator', kind: 'evade', called: true, observers: [{ id: 'patrol', kind: 'witness' }] };
}

/** Hlídka vyrazí, až když ji někdo zavolal; nejvyšší stupeň znamená, že už pátrá sama. */
export function patrolDue(state: WantedState, now: number): boolean {
  if (!state.level) return false;
  if (state.level >= MAX_WANTED_LEVEL) return true;
  return state.calledAt !== undefined && now >= state.calledAt + PATROL_DELAY_SECONDS[state.level];
}

/** Převlečení mimo dohled zmate popis pachatele: jednou za případ sníží pozornost o stupeň. */
export function disguiseWanted(state: WantedState, now: number): WantedState {
  if (state.watched || state.level < 2 || state.incidentIds.at(-1) === 'disguise') return state;
  return { ...state, level: state.level - 1 as WantedLevel, lastUpdatedAt: laterTime(now, state.lastUpdatedAt),
    incidentIds: [...state.incidentIds, 'disguise'].slice(-EVENT_HISTORY_LIMIT) };
}

/**
 * Updates pursuit visibility and cools one alert level at a time after the
 * player has been out of view. The clock uses GameTime.abs (real elapsed time).
 */
export function advanceWanted(state: WantedState, now: number, watched: boolean): WantedState {
  if (!validTime(now)) return state;
  const at = laterTime(now, state.lastUpdatedAt);
  if (!state.level) return state.watched ? { ...state, watched: false, lastUpdatedAt: at } : state;
  if (watched) {
    if (state.watched && at === state.lastUpdatedAt) return state;
    return { ...state, watched: true, lastObservedAt: at,
      nextDecayAt: at + WANTED_COOLING_GRACE_SECONDS, lastUpdatedAt: at };
  }
  if (state.watched) return { ...state, watched: false, nextDecayAt: at + WANTED_COOLING_GRACE_SECONDS, lastUpdatedAt: at };
  if (at < state.nextDecayAt) return state;

  const steps = 1 + Math.floor((at - state.nextDecayAt) / WANTED_LEVEL_INTERVAL_SECONDS);
  const level = Math.max(0, state.level - steps) as WantedLevel;
  if (level === 0) {
    const { incidentRole: _role, kind: _kind, calledAt: _called, filmed: _filmed, ...rest } = state;
    return { ...rest, level, watched: false, nextDecayAt: 0, lastUpdatedAt: at };
  }
  return { ...state, level, watched: false,
    nextDecayAt: state.nextDecayAt + steps * WANTED_LEVEL_INTERVAL_SECONDS, lastUpdatedAt: at };
}

/** Thin game adapter; the reducer functions above remain independently testable. */
export class WantedSystem {
  private current = emptyWantedState();

  /** Pátrání vyprchalo bez dopadení; dostane poslední stav před vychladnutím. */
  onCooled?: (last: WantedState) => void;

  constructor(private readonly onChange: (state: WantedState) => void = () => {}) {
    this.onChange(this.current);
  }

  get state(): WantedState { return this.current; }

  /** Restore a saved alert and apply the same real-time cooling clock used during play. */
  restore(value: unknown, now: number): WantedState {
    const saved = sanitizeWantedState(value) ?? emptyWantedState();
    let next = { ...saved, watched: false };
    if (next.level > 0 && saved.watched && validTime(now)) {
      // Closing the game cannot erase a sighting; a fresh grace interval starts on return.
      next = { ...next, nextDecayAt: Math.max(next.nextDecayAt, now + WANTED_COOLING_GRACE_SECONDS), lastUpdatedAt: Math.max(next.lastUpdatedAt, now) };
    } else {
      next = advanceWanted(next, now, false);
      // Natočený skutek nezmizí tím, že uplyne čas při zavřené aplikaci: vychladnutí ohlásí až další krok.
      if (saved.filmed && saved.level > 0 && !next.level) next = { ...saved, level: 1, watched: false, nextDecayAt: now, lastUpdatedAt: now };
    }
    return this.apply(next);
  }

  report(incident: WantedIncident, now: number): WantedState {
    return this.apply(reportWantedIncident(this.current, incident, now));
  }

  update(now: number, watched: boolean): WantedState {
    const before = this.current, next = this.apply(advanceWanted(before, now, watched));
    if (before.level > 0 && next.level === 0) this.onCooled?.(before);
    return next;
  }

  disguise(now: number): boolean {
    const before = this.current;
    return this.apply(disguiseWanted(before, now)) !== before;
  }

  /** Vyřízení případu ukončí pozornost i její původ; oznámí změnu HUDu. */
  clear(): WantedState {
    return this.apply(emptyWantedState());
  }

  private apply(next: WantedState): WantedState {
    if (next !== this.current) {
      this.current = next;
      this.onChange(next);
    }
    return this.current;
  }
}
