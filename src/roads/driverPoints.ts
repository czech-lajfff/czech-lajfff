import type { Offence } from './trafficOffences';

/** Česká bodová škála (zákon č. 361/2000 Sb., příloha): nejvýše 12 bodů. */
export const DRIVER_POINT_LIMIT = 12;

/** Bodové konto se ukládá jako absolutní čas `GameTime.abs` v sekundách. */
export interface DriverPointsState {
  points: number;
  /** Čas posledního bodovaného přestupku; ne-bodované přestupky lhůtu neresetují. */
  lastOffenceAt: number | null;
  /** Konec ročního zákazu řízení, který ve hře následuje po dosažení 12 bodů. */
  banUntil: number | null;
}

export interface DriverPointsUpdate {
  state: DriverPointsState;
  removedPoints: number;
  banEnded: boolean;
}

export interface DriverPointsAward extends DriverPointsUpdate {
  awarded: number;
  reachedLimit: boolean;
}

export const emptyDriverPoints = (): DriverPointsState => ({ points: 0, lastOffenceAt: null, banUntil: null });

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** Nejvyšší čas v sekundách, kde lze bezpečně přičíst tříleté výročí bez neplatného Date. */
const MAX_EPOCH_SECONDS = 8_640_000_000_000 - 4 * 366 * 86_400;
const validEpoch = (value: unknown): value is number => finite(value) && value > 0 && value <= MAX_EPOCH_SECONDS;

/** Jednoleté zákonné lhůty jsou kalendářní výročí; 29. únor se v ne-přestupném roce změní na 28. února. */
export function addCalendarYears(epochSeconds: number, years: number): number {
  const date = new Date(epochSeconds * 1000);
  const year = date.getUTCFullYear() + Math.trunc(years);
  const month = date.getUTCMonth();
  const day = Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return Date.UTC(year, month, day, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()) / 1000;
}

/** Z bodovaných přestupků, které hra rozpozná, přiřazuje body jen ty, jež odpovídají příloze zákona. */
export function pointsForTrafficOffence(kind: Offence, band: number, roadClass = '', limit = 0): number {
  if (kind === 'speed') return band >= 4 ? 6 : band === 3 ? 4 : band === 2 ? 2 : 0;
  if (kind === 'red') return 6;
  if (kind === 'wrongWay') {
    // Příloha boduje protisměr na dálnici / silnici pro motorová vozidla, ne běžnou jednosměrku.
    // V silničním grafu se motorroad=yes projeví výchozím limitem 80 km/h na třídě trunk.
    const motorRoad = roadClass === 'motorway' || roadClass === 'motorway_link' ||
      ((roadClass === 'trunk' || roadClass === 'trunk_link') && limit >= 80);
    return motorRoad ? 6 : 0;
  }
  // Jízda po chodníku / pěší cestě sama o sobě není v příloze bodovým jednáním.
  // Hra zatím nepoznává ohrožení ani omezení chodce na přechodu.
  return 0;
}

/** Nepravidelný / ručně upravený save nesmí dát hráči záporné body ani nekonečný zákaz. */
export function sanitizeDriverPoints(value: unknown, now?: number): DriverPointsState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyDriverPoints();
  const raw = value as Record<string, unknown>;
  const points = finite(raw.points) && Number.isInteger(raw.points) ? Math.min(DRIVER_POINT_LIMIT, Math.max(0, raw.points)) : 0;
  const nowOk = validEpoch(now);
  const lastOffenceAt = validEpoch(raw.lastOffenceAt) ? (nowOk ? Math.min(raw.lastOffenceAt, now) : raw.lastOffenceAt) : null;
  let banUntil = validEpoch(raw.banUntil) ? raw.banUntil : null;
  if (banUntil !== null && nowOk) banUntil = Math.min(banUntil, addCalendarYears(now, 1));
  // Při pozbytí oprávnění se podle § 123c(9) konto v registru vynuluje, zákaz ale trvá dál.
  if (banUntil !== null) return { points: 0, lastOffenceAt: null, banUntil };
  if (points === 0) return emptyDriverPoints();
  // Bodů bez výchozího data se nedá bezpečně odpočítávat, proto raději zahodíme neúplný stav.
  if (lastOffenceAt === null) return emptyDriverPoints();
  // Konzistentní hra při 12 bodech už uložila zákaz; ručně upravený stav převede na roční zákaz.
  if (points === DRIVER_POINT_LIMIT) return { points: 0, lastOffenceAt: null, banUntil: addCalendarYears(lastOffenceAt, 1) };
  return { points, lastOffenceAt, banUntil: null };
}

/** Uplatní odpočet podle § 123e: po 12 měsících 4, po 24 dalších 4, po 36 zbytek. */
export function advanceDriverPoints(state: DriverPointsState, now: number): DriverPointsUpdate {
  if (!finite(now)) return { state, removedPoints: 0, banEnded: false };
  if (state.banUntil !== null) {
    if (now < state.banUntil) return { state, removedPoints: 0, banEnded: false };
    return { state: emptyDriverPoints(), removedPoints: 0, banEnded: true };
  }
  if (state.points === 0 || state.lastOffenceAt === null || now < state.lastOffenceAt) {
    return { state, removedPoints: 0, banEnded: false };
  }

  let removed = 0;
  for (const [years, amount] of [[1, 4], [2, 4], [3, DRIVER_POINT_LIMIT]] as const) {
    if (now >= addCalendarYears(state.lastOffenceAt, years)) removed = amount === DRIVER_POINT_LIMIT ? state.points : Math.min(state.points, removed + amount);
  }
  const points = Math.max(0, state.points - removed);
  return {
    state: points === 0 ? emptyDriverPoints() : { ...state, points },
    removedPoints: state.points - points,
    banEnded: false,
  };
}

export function nextDriverPointDeduction(state: DriverPointsState, now: number): { at: number; points: number } | null {
  if (state.points === 0 || state.lastOffenceAt === null || state.banUntil !== null || !finite(now)) return null;
  for (const years of [1, 2, 3]) {
    const at = addCalendarYears(state.lastOffenceAt, years);
    if (at > now) return { at, points: years === 3 ? state.points : 4 };
  }
  return null;
}

/** Runtime adaptér nad čistými funkcemi; kontroluje datum jen při následujícím termínu odpočtu. */
export class DriverPointsAccount {
  private data = emptyDriverPoints();
  private nextCheckAt = Infinity;

  get state(): DriverPointsState { return { ...this.data }; }
  isBanned(now: number): boolean { return this.data.banUntil !== null && now < this.data.banUntil; }

  private schedule(now: number): void {
    this.nextCheckAt = this.data.banUntil ?? nextDriverPointDeduction(this.data, now)?.at ?? Infinity;
  }

  load(value: unknown, now?: number): void {
    this.data = sanitizeDriverPoints(value, now);
    this.nextCheckAt = -Infinity;
  }

  restore(value: unknown, now: number): DriverPointsUpdate {
    this.load(value, now);
    return this.update(now);
  }

  update(now: number): DriverPointsUpdate {
    if (now < this.nextCheckAt) return { state: this.state, removedPoints: 0, banEnded: false };
    const result = advanceDriverPoints(this.data, now);
    this.data = result.state;
    this.schedule(now);
    return { ...result, state: this.state };
  }

  record(kind: Offence, band: number, roadClass: string, limit: number, now: number): DriverPointsAward {
    const advanced = this.update(now);
    const amount = pointsForTrafficOffence(kind, band, roadClass, limit);
    if (amount === 0 || this.isBanned(now)) {
      return { ...advanced, state: this.state, awarded: 0, reachedLimit: false };
    }
    const awarded = Math.min(amount, DRIVER_POINT_LIMIT - this.data.points);
    const before = this.data.points;
    const points = before + awarded;
    const reachedLimit = before < DRIVER_POINT_LIMIT && points === DRIVER_POINT_LIMIT;
    this.data = {
      points: reachedLimit ? 0 : points,
      lastOffenceAt: reachedLimit ? null : now,
      banUntil: reachedLimit ? addCalendarYears(now, 1) : null,
    };
    this.schedule(now);
    return { state: this.state, removedPoints: advanced.removedPoints, banEnded: advanced.banEnded, awarded, reachedLimit };
  }
}
