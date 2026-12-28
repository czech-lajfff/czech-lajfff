// Sázky, pověst a uložení nočních závodů (#1144). Klíč savu je `streetRace`; `race` patří závodu člunů. Čistá logika.
import type { RaceKind } from './raceRoutes';

export interface RaceTier {
  /** pověst, od které je stupeň dostupný */
  rep: number;
  /** sázka na jedno auto (Kč) */
  stake: number;
  /** počet soupeřů a jejich zručnost (podíl meze přilnavosti, na kterou si troufnou) */
  rivals: number;
  skill: number;
}

/** výhra je součet vkladů všech aut, nic navíc nevzniká */
export const TIERS: readonly RaceTier[] = [
  { rep: 0, stake: 500, rivals: 1, skill: 0.72 },
  { rep: 10, stake: 2000, rivals: 2, skill: 0.8 },
  { rep: 30, stake: 5000, rivals: 3, skill: 0.87 },
  { rep: 60, stake: 15000, rivals: 3, skill: 0.93 },
];
export const MAX_REP = 100;

export const unlockedTiers = (rep: number): number => TIERS.filter((t) => rep >= t.rep).length;

/** dojel, nedojel (havárie, opuštění), zastavila ho hlídka */
export type RaceEnd = 'finished' | 'out' | 'police';

export interface RaceResult {
  kind: RaceKind;
  routeId: string;
  tier: number;
  end: RaceEnd;
  /** pořadí v cíli od 1 a počet aut */
  place: number;
  field: number;
  time: number;
  /** hráč během závodu ujel hlídce */
  escaped?: boolean;
}

export interface RaceBook {
  v: 1;
  rep: number;
  starts: number;
  wins: number;
  /** součet výher a proher ze sázek (Kč) */
  balance: number;
  best: Record<string, number>;
  /** vložená sázka běžícího závodu; po načtení savu propadá */
  open: { stake: number } | null;
  /** hráč už na srazu byl: telefon mu ukazuje, kde se něco děje */
  known: boolean;
  /** poslední výsledek pro telefon */
  last: LastRace | null;
}

export interface LastRace { kind: RaceKind; end: RaceEnd; place: number; field: number; time: number; prize: number; stake: number; rep: number }

export const emptyRaceBook = (): RaceBook => ({ v: 1, rep: 0, starts: 0, wins: 0, balance: 0, best: {}, open: null, known: false, last: null });

const MAX_BEST = 60;
const int = (v: unknown, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.trunc(v))) : 0;

/** Starší save bez klíče i poškozená data začnou od nuly. Rozjetý závod se neobnovuje, sázka propadla. */
export function readRaceBook(raw: unknown): RaceBook {
  const b = emptyRaceBook();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return b;
  const o = raw as Record<string, unknown>;
  b.rep = int(o.rep, 0, MAX_REP);
  b.known = o.known === true;
  b.last = readLast(o.last);
  b.starts = int(o.starts, 0, 1e6);
  b.wins = Math.min(b.starts, int(o.wins, 0, 1e6));
  b.balance = int(o.balance, -1e9, 1e9);
  if (o.best && typeof o.best === 'object' && !Array.isArray(o.best)) {
    for (const [k, t] of Object.entries(o.best).slice(-MAX_BEST)) {
      if (/^(sprint|circuit|drag):/.test(k) && k.length < 80 && typeof t === 'number' && t > 0 && t < 36000) b.best[k] = t;
    }
  }
  const open = o.open as { stake?: unknown } | null | undefined;
  if (open && typeof open === 'object' && int(open.stake, 0, 1e6) > 0) b.rep = Math.max(0, b.rep + REP.out);
  return b;
}

function readLast(raw: unknown): LastRace | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== 'sprint' && o.kind !== 'circuit' && o.kind !== 'drag') return null;
  if (o.end !== 'finished' && o.end !== 'out' && o.end !== 'police') return null;
  const time = typeof o.time === 'number' && o.time > 0 && o.time < 36000 ? o.time : 0;
  return { kind: o.kind, end: o.end, place: int(o.place, 1, 9), field: int(o.field, 1, 9), time, prize: int(o.prize, 0, 1e7), stake: int(o.stake, 0, 1e6), rep: int(o.rep, -MAX_REP, MAX_REP) };
}

const REP = { win: 4, tierBonus: 2, second: 1, last: -2, out: -5, police: -8, escaped: 3 } as const;

export function repChange(r: RaceResult): number {
  if (r.end === 'police') return REP.police;
  if (r.end === 'out') return REP.out;
  const base = r.place === 1 ? REP.win + REP.tierBonus * r.tier : r.place === r.field ? REP.last : r.place === 2 ? REP.second : 0;
  return base + (r.escaped ? REP.escaped : 0);
}

/** Vklad při startu; vlastní platbu dělá Economy. */
export const openRace = (b: RaceBook, stake: number): RaceBook =>
  ({ ...b, starts: b.starts + 1, balance: b.balance - stake, open: { stake } });

/** Závod přerušený pádem simulace: jako by nezačal. Vrací vklad k vrácení. */
export function voidRace(b: RaceBook): { book: RaceBook; stake: number } {
  if (!b.open) return { book: b, stake: 0 };
  return { book: { ...b, starts: Math.max(0, b.starts - 1), balance: b.balance + b.open.stake, open: null }, stake: b.open.stake };
}

export interface Settlement { book: RaceBook; prize: number; rep: number; record: boolean }

/** Vypořádá otevřený závod právě jednou. Bez otevřené sázky nic nevyplatí. */
export function settleRace(b: RaceBook, r: RaceResult): Settlement {
  if (!b.open) return { book: b, prize: 0, rep: 0, record: false };
  const won = r.end === 'finished' && r.place === 1;
  const prize = won ? b.open.stake * r.field : 0;
  const rep = Math.max(0, Math.min(MAX_REP, b.rep + repChange(r)));
  const old = b.best[r.routeId], record = r.end === 'finished' && r.time > 0 && (old === undefined || r.time < old);
  const best = { ...b.best };
  if (record) {
    delete best[r.routeId];
    best[r.routeId] = Math.round(r.time * 100) / 100;
    const keys = Object.keys(best);
    if (keys.length > MAX_BEST) delete best[keys[0]];
  }
  const last: LastRace = { kind: r.kind, end: r.end, place: r.place, field: r.field, time: r.time, prize, stake: b.open.stake, rep: rep - b.rep };
  return { book: { ...b, rep, wins: b.wins + (won ? 1 : 0), balance: b.balance + prize, best, open: null, last }, prize, rep: rep - b.rep, record };
}
