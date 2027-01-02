import { modeRules, type GameMode } from '../core/gameMode';
import type { Day } from '../attractions/calendar';
import { freeMuseumDays, exchangeRates, type ExchangeRates } from './purchaseRecords';

// Peněženka ukládá koruny v Kč, eura v celých centech.
export type ExchangeDirection = 'buy' | 'sell';
const GAME_RATE = { buyEuro: 24245, sellEuro: 24245 } as const;
type TradeRates = Pick<ExchangeRates, 'buyEuro' | 'sellEuro'>;

export function exchangeOffer(mode: GameMode, date: number, records: readonly ExchangeRates[] = exchangeRates) {
  if (!modeRules[mode].documentedActivities) return { kind: 'game' as const, rates: GAME_RATE };
  const rates = records.find(r => r.date === date);
  return rates ? { kind: 'documented' as const, rates } : null;
}

export const EXCHANGE_EUR = 10;
const MAX_EURO_CENTS = 100_000_000;

export function readEuroCents(raw: unknown): number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 && raw <= MAX_EURO_CENTS ? raw : 0;
}

export function exchangeQuote(direction: ExchangeDirection, rates: TradeRates): number {
  // Zaokrouhlení v neprospěch hráče (na haléře) brání zisku při směně tam a zpět.
  const milliczk = EXCHANGE_EUR * (direction === 'buy' ? rates.buyEuro : rates.sellEuro);
  return (direction === 'buy' ? Math.ceil(milliczk / 10) : Math.floor(milliczk / 10)) / 100;
}

export function exchangeBalance(czk: number, euroCents: number, direction: ExchangeDirection, rates: TradeRates): { czk: number; euroCents: number } | null {
  const price = exchangeQuote(direction, rates), cents = EXCHANGE_EUR * 100;
  const halere = Math.round(czk * 100);
  if (!Number.isSafeInteger(halere) || readEuroCents(euroCents) !== euroCents) return null;
  if (direction === 'buy') {
    if (czk < price || euroCents + cents > MAX_EURO_CENTS) return null;
    return { czk: Math.round(czk * 100 - price * 100) / 100, euroCents: euroCents + cents };
  }
  const credited = Math.round(halere + price * 100);
  if (euroCents < cents || !Number.isSafeInteger(credited)) return null;
  return { czk: credited / 100, euroCents: euroCents - cents };
}

export function dateKey({ y, m, d }: Pick<Day, 'y' | 'm' | 'd'>): number {
  return y * 10000 + m * 100 + d;
}
export const MUSEUM_PRICE = 360;
export const MUSEUM_TICKET_SECONDS = 30 * 86400;

export function museumHours({ y, m, d }: { y: number; m: number; d: number }): { open: number; close: number } | null {
  if ((y === 2026 && m === 12 && d === 24) || (y === 2027 && m === 1 && d === 1)) return null;
  return { open: 10, close: 18 };
}

export function museumAdmission(mode: GameMode, day: Day, hour: number, hasPass: boolean): 'free' | 'pass' | 'ticket' | 'closed' {
  const hours = museumHours(day);
  if (!hours || hour < hours.open || hour >= hours.close) return 'closed';
  if (museumFreeDay(mode, day)) return 'free';
  return hasPass ? 'pass' : 'ticket';
}

export function museumFreeDay(mode: GameMode, day: Day): boolean {
  return modeRules[mode].documentedActivities && freeMuseumDays.has(dateKey(day));
}

/** Vstupenka se použije jednou, v otevřené době a nejpozději před uplynutím 30 dnů od koupě. */
export interface MuseumPass { from: number; until: number }

export function readMuseumPass(raw: unknown): MuseumPass | null {
  if (!raw || typeof raw !== 'object' || !('from' in raw) || !('until' in raw)) return null;
  const { from, until } = raw;
  return typeof from === 'number' && Number.isFinite(from) && from >= 0 && until === from + MUSEUM_TICKET_SECONDS
    ? { from, until } : null;
}

export function validMuseumPass(pass: MuseumPass | null, now: number): boolean {
  return !!pass && now >= pass.from && now < pass.until;
}

export const GALLERY_PRICE = 250;

export function galleryAdmission({ y, m, d, wd }: { y: number; m: number; d: number; wd: number }): { open: number; close: number; price: number } | null {
  const md = m * 100 + d;
  if (wd === 1 || (y === 2026 && [101, 1224, 1225].includes(md)) || (y === 2027 && md === 101)) return null;
  // první neděle v měsíci i v dalších letech, zvláštní dny jsou ověřené jen pro rok 2026 (stejně jako `palaceFee`)
  const free = (wd === 0 && d <= 7) || (y === 2026 && [207, 208, 517, 1028, 1117].includes(md));
  return { open: 10, close: y === 2026 && md === 1231 ? 16 : 18, price: free ? 0 : GALLERY_PRICE };
}
