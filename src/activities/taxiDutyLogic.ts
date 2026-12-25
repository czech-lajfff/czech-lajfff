// Vlastní taxi v Real life (#198): průkaz, zápis vozu, směna a náklady na kilometr. Čistá logika bez světa a UI.
// Zdroje s datem ověření jsou v docs/ECONOMY.md, oddíl „Taxi v Real life“.
import { publicHoliday, weekday, type Day, type Hours } from '../attractions/calendar';

/** správní poplatky v Kč: průkaz řidiče (portal.gov.cz S6984) a zápis vozu přes Portál občana (S6910) */
export const PERMIT_FEE = 1000, CAR_FEE = 800;
/** platnost průkazu řidiče taxislužby v letech */
export const PERMIT_YEARS = 5;
/** hodinová mzda řidiče: pražský medián 33 825 Kč / 174 h (docs/ECONOMY.md) */
export const TAXI_WAGE = 194;
/** po delší pauze mimo vůz směna skončí (s) */
export const SHIFT_AWAY = 600;

/** Přepážka evidence taxislužby pražského magistrátu, Škodův palác. O svátcích zavřeno. */
export function officeHours(day: Day): Hours | null {
  if (publicHoliday(day)) return null;
  const close = [0, 18, 15, 18, 15, 11, 0][weekday(day)];
  return close ? { open: 8, close } : null;
}

/** Vyhlášky o cestovních náhradách: opotřebení Kč/km a benzin 95 Kč/l, platné od daného dne (RRRRMMDD). */
const RATES = [
  { from: 20260101, wear: 5.9, petrol: 34.7 }, // 573/2025 Sb.
  { from: 20261001, wear: 5.9, petrol: 41.8 }, // 175/2026 Sb.
  { from: 20270101, wear: 6, petrol: 39.7 }, // 301/2026 Sb.
] as const;
/** skutečná spotřeba benzinových aut českých domácností v l/100 km (ČSÚ, rok 2021) */
export const CONSUMPTION = 6.6;

/** palivo a opotřebení vlastního vozu v Kč za kilometr */
export function kmCost({ y, m, d }: Day): number {
  const at = y * 10000 + m * 100 + d;
  const rate = [...RATES].reverse().find((r) => r.from <= at) ?? RATES[0];
  return rate.wear + rate.petrol * CONSUMPTION / 100;
}

export type TaxiKindOfWork = 'firm' | 'own';
export interface TaxiShift {
  kind: TaxiKindOfWork;
  /** odpracované sekundy ve voze */ worked: number;
  /** spropitné za směnu v Kč */ tips: number;
  rides: number;
  /** metry se zákazníkem a bez něj, za které se ještě neodečetlo palivo a opotřebení */ fareM: number; emptyM: number;
  /** kdy řidič vystoupil (`GameTime.abs`); chybí, když je ve voze */ leftAt?: number;
}
export interface TaxiSave {
  /** konec platnosti průkazu (`GameTime.abs`) */ permitUntil?: number;
  shift?: TaxiShift;
}

/** Vyúčtování jízdy vlastním vozem, nebo směny ve služebním. */
export type TaxiBill =
  | { kind: 'own'; fare: number; tip: number; fareM: number; emptyM: number; cost: number; net: number }
  | { kind: 'firm'; worked: number; wage: number; tips: number; net: number };

export const newShift = (kind: TaxiKindOfWork): TaxiShift => ({ kind, worked: 0, tips: 0, rides: 0, fareM: 0, emptyM: 0 });

/** Odečte palivo a opotřebení za všechny kilometry od posledního vyúčtování. */
export function ownBill(s: TaxiShift, fare: number, tip: number, day: Day): TaxiBill & { kind: 'own' } {
  const { fareM, emptyM } = s, cost = Math.round((fareM + emptyM) / 1000 * kmCost(day));
  s.fareM = s.emptyM = 0;
  return { kind: 'own', fare, tip, fareM, emptyM, cost, net: fare + tip - cost };
}

/** Mzda se vyplácí jednou, na konci směny; spropitné dostal řidič hned po jízdě. */
export function firmBill(s: TaxiShift): TaxiBill & { kind: 'firm' } {
  const wage = Math.round(s.worked / 3600 * TAXI_WAGE);
  return { kind: 'firm', worked: s.worked, wage, tips: s.tips, net: wage + s.tips };
}

const amount = (v: unknown, max: number): number => typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0;
const stamp = (v: unknown): number | undefined => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e11 ? v : undefined;

/** Stav z uložené pozice; poškozená směna se zahodí. */
export function readTaxi(raw: unknown): TaxiSave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>, permitUntil = stamp(r.permitUntil), out: TaxiSave = permitUntil ? { permitUntil } : {};
  const s = r.shift as Record<string, unknown> | undefined;
  if (s && typeof s === 'object' && (s.kind === 'firm' || s.kind === 'own')) {
    const leftAt = stamp(s.leftAt);
    out.shift = { kind: s.kind, worked: amount(s.worked, 1e7), tips: Math.round(amount(s.tips, 1e7)), rides: Math.round(amount(s.rides, 1e5)),
      fareM: amount(s.fareM, 1e8), emptyM: amount(s.emptyM, 1e8), ...(leftAt ? { leftAt } : {}) };
  }
  return out;
}
