// Ověřená veřejná sezóna 2026/27. Další zimy neotevíráme bez potvrzeného kalendáře.
import { inRange, isOpenAt, ymd, type Day, type Hours } from './calendar';
import type { RinkId } from './rinkSites';

export type { RinkId };

export const RINK_SESSIONS = [{ open: 9, close: 12 }, { open: 12.5, close: 15 },
  { open: 15.75, close: 18 }, { open: 18.5, close: 22 }] as const;
export const RINK_SEASON = {
  wenceslas: {
    from: { y: 2026, m: 11, d: 28 }, to: { y: 2027, m: 2, d: 14 }, entry: 200, rental: 150,
  },
  letna: {
    from: { y: 2026, m: 11, d: 14 }, to: { y: 2027, m: 3, d: 7 }, entry: 150, rental: 130,
  },
} as const;

export const rinkInSeason = (id: RinkId, day: Day): boolean => inRange(day, RINK_SEASON[id].from, RINK_SEASON[id].to);

/** Přestávky na úpravu ledu jsou mimo bloky. Konce intervalů nejsou součástí otevírací doby. */
export function rinkSessions(id: RinkId, day: Day): Hours[] {
  if (!rinkInSeason(id, day)) return [];
  const d = ymd(day);
  if (id === 'letna' && d === 20261115) return [RINK_SESSIONS[0], { open: 16.5, close: 18 }, { open: 18.5, close: 21 }];
  const close = id === 'wenceslas' ? (d === 20261231 ? 18 : 22) : d === 20261224 ? 16 : d === 20261231 ? 20 : 21;
  return RINK_SESSIONS.filter((h) => h.open < close).map((h) => ({ open: h.open, close: Math.min(h.close, close) }));
}

/** Herní bezpečnostní pravidlo, ne zveřejněný provozní předpis pro chlazená kluziště. */
export const rinkFrozen = (temp: number): boolean => Number.isFinite(temp) && temp <= 0;

export function rinkOpen(id: RinkId, day: Day, hour: number, temp: number): boolean {
  return rinkFrozen(temp) && rinkSessions(id, day).some((h) => isOpenAt(h, hour));
}

/** Odhad návštěvnosti: ve špičce asi 20 m² ledu na Václavském náměstí a 33 m² na Letné na jednoho bruslaře. */
const PEAK_SKATERS: Record<RinkId, number> = { wenceslas: 18, letna: 26 };
export function skaterCount(id: RinkId, hour: number, rain: number, snow: number): number {
  const share = hour >= 16 && hour < 20 ? 1 : hour < 11 ? 0.4 : 0.65;
  return Math.max(2, Math.round(PEAK_SKATERS[id] * share * (1 - 0.65 * Math.max(rain, snow))));
}

/** děti jezdí do osmi večer, potom už jen dospělí */
export const kidsOnIce = (hour: number): boolean => hour < 20;

/** diváci u mantinelu podle počtu lidí na ledě */
export const spectatorCount = (skaters: number): number => Math.min(12, Math.round(skaters * 0.45));

/** jak moc je led rozježděný (0–1): po úpravě hladký, do konce bloku stop přibývá */
export function iceWear(sessions: readonly Hours[], hour: number): number {
  const s = sessions.find((h) => isOpenAt(h, hour));
  return s ? 0.12 + 0.88 * Math.min(1, (hour - s.open) / (s.close - s.open)) : 0.06;
}
