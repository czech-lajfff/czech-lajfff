// Placená služba hasiče, záchranáře a policisty (Real life): odsloužený a placený čas, přerušení, výjezdy a výplata.
// Sazby, délky služeb a četnost výjezdů s prameny: docs/ECONOMY.md.
import { AMBULANCE_HOURLY_RATE } from './emsDispatch';
import { FIRE_HOURLY_RATE } from './fireRating';
import { POLICE_HOURLY_RATE } from './roadsideCheck';

export const DUTY_KINDS = ['fire', 'ambulance', 'police'] as const;
export type DutyKind = typeof DUTY_KINDS[number];

const HOUR = 3600;
/** Od vchodu stanice (m); blíž je člověk ve službě i pěšky. */
export const STATION_RADIUS = 60;
/** Po této době mimo službu (s) služba skončí. */
export const ABSENCE_LIMIT = 15 * 60;
/** Když složka nemůže výjezd zahájit, zkusí se znovu (s). */
const RETRY = 30;

export interface DutyTerms {
  /** hrubá hodinová mzda (Kč) */ rate: number;
  /** nejvýš placených hodin; zásah se platí i nad ně */ paidHours: number;
  /** celá délka služby (h); zbytek nad placené hodiny je pohotovost bez mzdy */ spanHours: number;
}
/** Hasič 24 h, z toho 16 h služby a 8 h pohotovosti (zákon č. 361/2003 Sb., § 53 odst. 5). */
export const DUTY_TERMS: Readonly<Record<DutyKind, DutyTerms>> = {
  fire: { rate: FIRE_HOURLY_RATE, paidHours: 16, spanHours: 24 },
  ambulance: { rate: AMBULANCE_HOURLY_RATE, paidHours: 12, spanHours: 12 },
  police: { rate: POLICE_HOURLY_RATE, paidHours: 10, spanHours: 10 },
};

/** Zásahy pražských stanic za rok 2024 podle ročenky HZS ČR; klíč je `id` místa ve services.json. */
const FIRE_STATION_CALLS: Readonly<Record<string, number>> = {
  'way/34119286': 2558, // centrální stanice Sokolská
  'node/13970697044': 1233, // Petřiny
  'way/371625421': 2313, // Holešovice
  'way/43920867': 1608, // Strašnice
  'way/1130880048': 1092, // Krč
  'way/364692590': 1206, // Smíchov
};
/** Průměr deseti pražských stanic bez útvaru na Hradě. */
const FIRE_AVERAGE_CALLS = 13_384 / 10;
/** Přes 146 000 událostí za rok 2025; ve dne 38 a v noci 31 posádek. */
const EMS_CALLS_PER_CREW = 146_000 / ((38 + 31) / 2);

/** Střední doba mezi výjezdy jedné posádky (s); null = doložený údaj chybí a výjezdy samy nechodí. */
export function meanCallGap(kind: DutyKind, site: string): number | null {
  if (kind === 'fire') return 366 * 24 * HOUR / (FIRE_STATION_CALLS[site] ?? FIRE_AVERAGE_CALLS);
  return kind === 'ambulance' ? 365 * 24 * HOUR / EMS_CALLS_PER_CREW : null;
}

/** Výjezdy přicházejí nezávisle na sobě: exponenciální rozestup se stejnou střední hodnotou. */
export function nextCallIn(kind: DutyKind, site: string, rnd: () => number): number | null {
  const mean = meanCallGap(kind, site);
  return mean === null ? null : -Math.log(1 - Math.min(rnd(), 1 - 1e-9)) * mean;
}

export interface Duty {
  kind: DutyKind;
  /** `id` stanice ve services.json */ site: string;
  /** celá doba od nástupu (s) */ served: number;
  /** z toho placená (s) */ paid: number;
  /** dokončené výjezdy */ calls: number;
  /** jak dlouho je člověk právě mimo službu (s) */ away: number;
  /** za jak dlouho přijde další výjezd (s) */ nextCall: number | null;
}
export const newDuty = (kind: DutyKind, site: string, rnd: () => number): Duty =>
  ({ kind, site, served: 0, paid: 0, calls: 0, away: 0, nextCall: nextCallIn(kind, site, rnd) });

/** Hrubá mzda; hodnocení zásahu ji nemění. */
export const dutyPay = (d: Pick<Duty, 'kind' | 'paid'>): number => Math.round(DUTY_TERMS[d.kind].rate * d.paid / HOUR);
export const onStandby = (d: Duty): boolean => d.paid >= DUTY_TERMS[d.kind].paidHours * HOUR;

export type DutyEvent = 'left' | 'returned' | 'standby' | 'call' | 'absent' | 'over';

/** Posune službu o `dt` sekund. `present` = na stanici nebo ve služebním voze, `onCall` = běží výjezd. */
export function advanceDuty(d: Duty, dt: number, present: boolean, onCall: boolean): DutyEvent[] {
  if (!(dt > 0)) return [];
  const { paidHours, spanHours } = DUTY_TERMS[d.kind], events: DutyEvent[] = [], limit = paidHours * HOUR;
  d.served += dt;
  if (present || onCall) {
    if (d.away > 0) { d.away = 0; events.push('returned'); }
    if (onCall) d.paid += dt; // zásah se platí celý, i když přesáhne směnu
    else if (d.paid < limit) {
      d.paid = Math.min(limit, d.paid + dt);
      if (d.paid >= limit && spanHours > paidHours) events.push('standby');
    }
    if (d.nextCall !== null) d.nextCall = Math.max(0, d.nextCall - dt);
  } else {
    if (d.away === 0) events.push('left');
    d.away += dt;
  }
  if (onCall) return events;
  if (d.away >= ABSENCE_LIMIT) events.push('absent');
  else if (d.served >= spanHours * HOUR) events.push('over');
  else if (d.nextCall === 0 && d.away === 0) events.push('call');
  return events;
}

/** Po pokusu o výjezd: při úspěchu nový rozestup, jinak brzký další pokus. */
export function callAttempted(d: Duty, started: boolean, rnd: () => number): void {
  d.nextCall = started ? nextCallIn(d.kind, d.site, rnd) : RETRY;
}

/** Rozdělaná služba z uložené pozice; poškozený záznam se zahodí. */
export function readDuty(raw: unknown): Duty | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const r = raw as Record<string, unknown>;
  const seconds = (v: unknown, max: number): v is number => typeof v === 'number' && v >= 0 && v <= max;
  if (!DUTY_KINDS.includes(r.kind as DutyKind) || typeof r.site !== 'string' || !r.site || r.site.length > 64) return;
  const kind = r.kind as DutyKind;
  if (!seconds(r.served, 48 * HOUR) || !seconds(r.paid, r.served + 1) || !seconds(r.away, r.served + 1)
    || typeof r.calls !== 'number' || !Number.isSafeInteger(r.calls) || r.calls < 0) return;
  const mean = meanCallGap(kind, r.site);
  // bez platného rozestupu se počítá se středním
  const nextCall = mean === null ? null : seconds(r.nextCall, 30 * mean) ? r.nextCall : mean;
  return { kind, site: r.site, served: r.served, paid: r.paid, calls: r.calls, away: Math.min(r.away, ABSENCE_LIMIT), nextCall };
}
