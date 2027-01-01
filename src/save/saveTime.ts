// Čas posledního uložení: jediný výpočet a pražský zápis pro hlavní nabídku, načítání i pauzu.
import { fmtDate } from '../i18n';

const ZONE = 'Europe/Prague';

/** Okamžik uložení v ms, null = pozice čas nenese. */
export function savedMoment(save: { savedAt?: string } | null | undefined): number | null {
  const ms = save?.savedAt ? Date.parse(save.savedAt) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** Datum a čas uložení v Praze. */
export function savedDateText(ms: number): string {
  return fmtDate(new Date(ms), { dateStyle: 'medium', timeStyle: 'short', timeZone: ZONE });
}

/** Jen hodiny a minuty uložení v Praze (hláška hned po uložení). */
export function savedClockText(ms: number): string {
  return fmtDate(new Date(ms), { hour: '2-digit', minute: '2-digit', timeZone: ZONE });
}
