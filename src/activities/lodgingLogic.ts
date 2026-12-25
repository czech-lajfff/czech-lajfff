import { hash01 } from '../core/util';
import { inPositionLimit } from '../geo/limits';

export const LODGING_KINDS = ['hotel', 'hostel', 'guest_house', 'botel', 'apartment', 'camp_site'] as const;
export type LodgingKind = typeof LODGING_KINDS[number];
export const lodgingKind = (kind: unknown): kind is LodgingKind => LODGING_KINDS.some(k => k === kind);
export type Stars = 2 | 3 | 4 | 5;
export const GUEST_HOUSE_BREAKFAST = { openHour: 7, closeHour: 10, durationSeconds: 30 * 60, energy: 5 } as const;
export interface Property { id: number; kind: LodgingKind; stars?: Stars; starsSource?: 'osm' | 'estimate' }
export interface Stay {
  id: number; day: number; nights: number; paid: boolean;
  kind?: LodgingKind; entrance?: { x: number; z: number }; breakfastDay?: number; hotelStars?: Stars;
}
export interface SavedStay extends Stay { v: 2; inside: boolean }

export const DAY = 86400;
/** Nejdelší pobyt na jedné rezervaci včetně prodloužení; stejnou mez má i čtení uložené hry. */
export const MAX_NIGHTS = 7;
const HOUR = 3600;
export const calendarDay = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86400000;
const HOTEL_STAR_BUCKETS = [1 / 156, 59 / 156, 131 / 156];
const clamp01 = (n: number) => Math.max(0, Math.min(1 - Number.EPSILON, n));

/**
 * Hotel class: exact OSM `stars` when present; otherwise a reproducible estimate.
 * The fallback follows the observed Prague tag distribution and favours larger,
 * more central buildings without presenting a named venue as a real classification.
 */
export function hotelClass(id: number, osmStars?: number, x = 0, z = 0, footprint?: readonly [number, number]) {
  if (osmStars === 2 || osmStars === 3 || osmStars === 4 || osmStars === 5)
    return { stars: osmStars as Stars, source: 'osm' as const };
  const area = footprint ? Math.max(0, footprint[0]) * Math.max(0, footprint[1]) : 0;
  const centrality = clamp01(1 - Math.hypot(x, z) / 6500);
  const size = clamp01((area - 100) / 1800);
  const score = clamp01(hash01(id) + (centrality - 0.5) * 0.2 + (size - 0.5) * 0.2);
  const stars: Stars = score < HOTEL_STAR_BUCKETS[0] ? 2 : score < HOTEL_STAR_BUCKETS[1] ? 3 : score < HOTEL_STAR_BUCKETS[2] ? 4 : 5;
  return { stars, source: 'estimate' as const };
}

export const stars = (id: number): Stars => hotelClass(id).stars;
export function hours(kind?: LodgingKind) {
  switch (kind) {
    case 'apartment': return { from: 15, to: 24, out: 11 };
    case 'camp_site': return { from: 13, to: 17, out: 10 };
    case 'guest_house': return { from: 15, to: 23, out: 10 };
    default: return { from: 14, to: 23, out: 10 };
  }
}
export function receptionOpen(seconds: number, kind?: LodgingKind) {
  const { from, to } = hours(kind);
  return seconds >= from * HOUR && seconds < to * HOUR;
}
export const arrivalDay = (day: number, seconds: number, kind?: LodgingKind) => day + (seconds >= hours(kind).to * HOUR ? 1 : 0);
export const checkout = (day: number, nights: number, kind?: LodgingKind) => (day + nights) * DAY + hours(kind).out * HOUR;
export const keyValid = (now: number, until: number) => now < until;
const dateAt = (day: number) => new Date(day * 86400000);
export function campingSeason(day: number) {
  const m = dateAt(day).getUTCMonth() + 1;
  return m >= 5 && m <= 9;
}

export function nightlyRate(kind: LodgingKind, rating: Stars, day: number): number {
  const date = dateAt(day), m = date.getUTCMonth() + 1, d = date.getUTCDate();
  // Stan a jeden dospělý: jednotné sezónní ceny bez víkendové přirážky.
  if (kind === 'camp_site') return m >= 6 && m <= 8 ? 370 : 320;
  const season = m === 12 && d === 31 ? 2.4 : m === 12 && d >= 24 ? 1.6
    : m >= 6 && m <= 8 ? 1.25 : m <= 2 ? 0.9 : 1;
  const weekend = [5, 6].includes(date.getUTCDay()) ? 1.15 : 1;
  const base = kind === 'hotel' ? [1100, 1400, 1850, 2900][rating - 2]
    : { hostel: 450, guest_house: 1100, botel: 1800, apartment: 1800 }[kind];
  return Math.round(base * season * weekend / 10) * 10;
}

/** Jedna dospělá osoba; datum příjezdu se do poplatku nepočítá. */
export function quote(p: Property, day: number, nights: number) {
  if (!Number.isInteger(nights) || nights < 1 || nights > MAX_NIGHTS) throw new RangeError('nights');
  let room = 0, vacant = true, inSeason = true;
  for (let i = 0; i < nights; i++) {
    room += nightlyRate(p.kind, p.stars ?? stars(p.id), day + i);
    if (hash01(p.id ^ Math.imul(day + i, 2654435761)) < 0.10) vacant = false;
    if (p.kind === 'camp_site' && !campingSeason(day + i)) inSeason = false;
  }
  const fee = nights * 50;
  return { room, fee, total: room + fee, available: vacant && inSeason, inSeason, until: checkout(day, nights, p.kind) };
}

/**
 * Prodloužení zaplaceného pobytu o jednu noc: cena a obsazenost té noci, která navazuje na dosavadní odjezd.
 * Po zmeškaném odjezdu ji lze doplatit jen do začátku příjmu dalších hostů.
 */
export function extension(p: Property, s: Stay, day: number, seconds: number) {
  if (!s.paid || s.id !== p.id || !(stayActive(s, day, seconds) || lateCheckout(s, day, seconds))) return;
  if (s.nights >= MAX_NIGHTS) return { state: 'limit' as const };
  const q = quote(p, s.day + s.nights, 1);
  return q.available ? { state: 'offer' as const, total: q.total, fee: q.fee, nights: s.nights + 1 }
    : { state: q.inSeason ? 'full' as const : 'season' as const };
}

/** Patro hotelového pokoje: vyšší třída bydlí výš, nejvýš pod střechou skutečného domu (0 = přízemí, dům není načtený). */
export function roomFloor(rating: Stars, buildingHeight = 0) {
  const top = Math.max(0, Math.floor((buildingHeight - 1) / FLOOR_HEIGHT) - 1);
  return Math.min(rating - 1, top);
}
/**
 * Směr výhledu z okna: od domu do ulice. Hráč ke dveřím nemusí stát čelem, proto se směr zády k němu použije jen
 * tehdy, když je před ním volno; jinak vyhraje směr s nejdelším volným paprskem. `clear` = volná vzdálenost (m).
 */
export function outlook(heading: number, clear: (heading: number) => number): number {
  let best = heading, far = clear(heading);
  if (far >= 12) return heading;
  for (let i = 1; i < 16; i++) {
    const h = heading + i * Math.PI / 8, d = clear(h);
    if (d > far + 0.5) { best = h; far = d; }
  }
  return best;
}
export const FLOOR_HEIGHT = 3.3;

export function stayActive(s: Stay, day: number, seconds: number) {
  if (!s.paid) return s.day >= arrivalDay(day, seconds, s.kind) && s.day <= day + 1;
  return day >= s.day && keyValid(day * DAY + seconds, checkout(s.day, s.nights, s.kind));
}
/** Host zmeškal odjezd a pokoj ještě nečeká na dalšího hosta: klíč neplatí, další noc jde doplatit. */
export function lateCheckout(s: Stay, day: number, seconds: number) {
  return s.paid && day === s.day + s.nights && !stayActive(s, day, seconds) && seconds < hours(s.kind).from * HOUR;
}
/** Připomínka celou hodinu před odjezdem. */
export const checkoutReminder = (s: Stay, day: number, hour: number) =>
  s.paid && day === s.day + s.nights && hour === hours(s.kind).out - 1;
export function canEnterApartment(s: Stay, day: number, seconds: number) {
  return s.paid && s.kind === 'apartment' && stayActive(s, day, seconds)
    && (day > s.day || receptionOpen(seconds, s.kind));
}
export function apartmentCodes(s: Pick<Stay, 'id' | 'day'>) {
  const offset = Math.floor(hash01(s.id ^ s.day) * 9000);
  return [0, 2871, 5027].map(n => String(1000 + (offset + n) % 9000));
}
export const breakfastAvailable = (s: Stay, day: number, seconds: number) => s.kind === 'guest_house' &&
  s.paid && stayActive(s, day, seconds) && day > s.day && s.breakfastDay !== day
  && seconds >= GUEST_HOUSE_BREAKFAST.openHour * HOUR && seconds < GUEST_HOUSE_BREAKFAST.closeHour * HOUR;

/** První verze neměla druh ani dveře. Staré ID a termín zůstávají, druh doplní katalog. */
export function readStay(raw: unknown): SavedStay | undefined {
  const s = raw as Partial<SavedStay> | null;
  if (!s || (s.v !== undefined && s.v !== 2) || !Number.isSafeInteger(s.id) || !Number.isInteger(s.day)
    || Math.abs(s.day!) >= 100000 || !Number.isInteger(s.nights) || s.nights! < 1 || s.nights! > MAX_NIGHTS
    || typeof s.paid !== 'boolean') return;
  const kind = s.v === 2 && lodgingKind(s.kind) ? s.kind : undefined;
  const p = s.entrance;
  const entrance = kind && typeof p?.x === 'number' && typeof p?.z === 'number' && inPositionLimit(p.x, p.z)
    ? { x: p.x, z: p.z } : undefined;
  const breakfastDay = kind === 'guest_house' && Number.isInteger(s.breakfastDay) && s.breakfastDay! > s.day!
    && s.breakfastDay! <= s.day! + s.nights! ? s.breakfastDay : undefined;
  const hotelStars = kind === 'hotel' && [2, 3, 4, 5].includes(s.hotelStars as number) ? s.hotelStars : undefined;
  return { v: 2, id: s.id!, day: s.day!, nights: s.nights!, paid: s.paid, kind, entrance, breakfastDay, hotelStars, inside: s.inside === true };
}
