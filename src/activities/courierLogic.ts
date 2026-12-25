// Čistá logika minihry Kurýr (bez three.js): časový limit z délky trasy, odměna a hodnocení zákazníka.
import type { TKey } from '../i18n';
import { hash01 } from '../core/util';
import { EDGE } from '../data/roadCodec.mjs';
import type { RoadGraph } from '../roads/RoadGraph';

export interface CourierDemandWeather {
  enabled: boolean;
  rain: number;
  snow: number;
  temp: number;
}

export type CourierDemandLevel = 'quiet' | 'steady' | 'busy';

export interface CourierDemand {
  /** Modelová intenzita 0–1; nejde o počet skutečných objednávek v Praze. */
  intensity: number;
  /** Počet nabídek v telefonu; při stejném dni a semínku je za stejných podmínek stálý. */
  offers: number;
  level: CourierDemandLevel;
}

const DAY_DEMAND = [1, 0.96, 0.97, 0.98, 1, 1.06, 1.03];
const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

function hourDistance(a: number, b: number): number {
  const delta = ((a - b + 36) % 24) - 12;
  return Math.abs(delta);
}

/**
 * Orientační počet nabídek, nikoli změna tarifu. Špičky odpovídají pražskému podkladu 11–13 a 18–20 h;
 * víkend a nepříznivé počasí mění četnost jen mírně. Vstup používá místní pražský čas a stav z GameCtx.
 */
export function courierDemand(hour: number, weekday: number, weather: CourierDemandWeather, seed: number, day: number): CourierDemand {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 0;
  const lunch = Math.exp(-0.5 * (hourDistance(h, 12) / 1.45) ** 2);
  const dinner = Math.exp(-0.5 * (hourDistance(h, 19) / 1.5) ** 2);
  const mealPeak = Math.max(lunch, dinner);
  const weekdayIndex = ((Math.trunc(weekday) % 7) + 7) % 7;
  const dayFactor = DAY_DEMAND[weekdayIndex] ?? 1;
  const rain = weather.enabled ? clamp01(weather.rain) : 0;
  const snow = weather.enabled ? clamp01(weather.snow) : 0;
  const freezing = weather.enabled && Number.isFinite(weather.temp) && weather.temp <= 0;
  const weatherFactor = 1 + 0.16 * rain + 0.18 * snow + (freezing ? 0.08 : 0);
  const intensity = Math.max(0.08, Math.min(0.98, (0.11 + 0.78 * mealPeak) * dayFactor * weatherFactor));

  // Jeden denní los drží počet nabídek neměnný při opakovaném otevření stejné nabídky, ale zůstává
  // deterministický pro uložené semínko počasí. Vyšší intenzita nemůže ve stejný den počet snížit.
  const dailyJitter = hash01((seed | 0) ^ Math.imul((day | 0) + 1, 0x9e3779b1));
  const offers = Math.max(1, Math.min(3, Math.floor(1 + 2 * intensity + dailyJitter)));
  const level: CourierDemandLevel = intensity < 0.34 ? 'quiet' : intensity < 0.7 ? 'steady' : 'busy';
  return { intensity, offers, level };
}

/** Rozvoz malých nákupů běží přes den; hodiny jsou odhad, ne otevírací doba konkrétní prodejny. */
export const basketOpen = (hour: number): boolean => hour >= 7 && hour < 21;
/** Podíl nabídek s nákupem: v jídelní špičce převažují hotová jídla. */
export const basketShare = (intensity: number): number => Math.max(0.35, 0.95 - 0.6 * intensity);

/** Pevný semenný klíč nabídky podle dne, pražské hodiny, místa a počasí; žádné Math.random ani síťové volání. */
export function courierOfferSeed(seed: number, timeMinute: number, weekday: number, x: number, z: number, weather: CourierDemandWeather, groceries: boolean): number {
  const values = [
    seed | 0,
    Math.floor(timeMinute) | 0,
    Math.trunc(weekday),
    Math.floor(x / 200),
    Math.floor(z / 200),
    Math.round(clamp01(weather.enabled ? weather.rain : 0) * 8),
    Math.round(clamp01(weather.enabled ? weather.snow : 0) * 8),
    weather.enabled && Number.isFinite(weather.temp) && weather.temp <= 0 ? 1 : 0,
    groceries ? 1 : 0,
  ];
  let hash = 0x811c9dc5;
  for (const value of values) hash = Math.imul(hash ^ (value | 0), 0x01000193);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** průměrná rychlost kurýra na e-kole ve městě (m/s) pro limit */
const COURIER_SPEED = 5;

/** časový limit (s) podle délky trasy vyzvednutí + doručení po silniční síti (m) */
export function courierTimeLimit(pickupLen: number, deliveryLen: number): number {
  return Math.round(((pickupLen + deliveryLen) / COURIER_SPEED) * 1.25 + 60);
}

/** základní odměna (Kč): nástupné + sazba za km trasy */
export function courierBaseReward(pickupLen: number, deliveryLen: number): number {
  return Math.round(35 + 24 * ((pickupLen * 0.5 + deliveryLen) / 1000));
}

export interface CourierResult { reward: number; stars: number; tip: number; late: boolean }

/**
 * Vyhodnocení doručení: zbývající čas (s, záporný = pozdě), limit (s), počet nárazů cestou.
 * 5 hvězd = včas s rezervou ≥ 30 % a bez nárazu; každý náraz −1 (max. −2); pozdě 3, víc než minutu 2, přes 3 min 1.
 */
export function courierResult(base: number, left: number, limit: number, bumps: number): CourierResult {
  const late = left < 0;
  let stars = late ? (left > -60 ? 3 : left > -180 ? 2 : 1) : left / limit >= 0.3 ? 5 : 4;
  stars = Math.max(1, stars - Math.min(2, bumps));
  const tip = !late && stars >= 4 ? Math.round(base * (stars === 5 ? 0.25 : 0.1)) : 0;
  const reward = Math.max(10, Math.round(base * (late ? Math.max(0.4, 1 + left / 600) : 1)) + tip);
  return { reward, stars, tip, late };
}

/** klouzavý průměr hodnocení (zobrazení s jedním desetinným místem) */
export function averageRating(sum: number, count: number): number {
  return count ? Math.round((sum / count) * 10) / 10 : 0;
}

/** „3:05“ */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(Math.abs(sec)));
  return `${sec < 0 ? '−' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** kategorie provozovny bez obchodního jména (ochranné známky); hodnota je klíč slovníku src/i18n */
export const SHOP_LABEL: Record<string, TKey> = { restaurant: 'courier.shop.restaurant', fast_food: 'courier.shop.fast_food', cafe: 'courier.shop.cafe', pub: 'courier.shop.pub', bar: 'courier.shop.bar' };

/** Každé okno zahrnuje cestu od předchozí zastávky a obsluhu. V civilním tempu
 * počítáme i s čekáním a nakládkou, ne s maximální rychlostí vozidla. */
export function deliveryLeg(meters: number, bags: number, realistic: boolean) {
  const seconds = Math.round(meters / (bags > 1 ? 6 : 4) + (realistic ? 600 : 65) + bags * 20);
  return { seconds, base: realistic ? Math.round(seconds * 240 / 3600) : courierBaseReward(0, meters) };
}

/** Orientační příprava jedné nabídky; víc položek se chystá souběžně. */
const PREPARATION_SECONDS: Readonly<Record<string, number>> = {
  restaurant: 420,
  fast_food: 240,
  cafe: 180,
  pub: 360,
  bar: 300,
  // vychystání menšího nákupu, herní odhad
  shop: 480,
};

export function courierPreparationSeconds(placeType: string, orders: number, realistic: boolean): number {
  if (!realistic) return 8;
  const count = Math.max(1, Math.min(3, Math.trunc(Number.isFinite(orders) ? orders : 1)));
  return (PREPARATION_SECONDS[placeType] ?? PREPARATION_SECONDS.restaurant) + (count - 1) * 45;
}

/** Explicitně povolená cyklotrasa zůstává průjezdná i přes pěší plochu. */
export function courierBikeMayRide(roadClass: string, bicycleDirections = 0): boolean {
  return (roadClass !== 'pedestrian' && roadClass !== 'square') || bicycleDirections !== 0;
}

/** Omezení vychází z nejbližší hrany všech tříd, nikoli z blízké pěší cesty. */
export function courierBikeInWalkingZone(graph: RoadGraph, x: number, z: number): boolean {
  const nearest = graph.nearest(x, z, null, 12);
  return !!nearest && nearest.dist < graph.d.ways.w[graph.d.edges.way[nearest.edge]] / 2
    && !courierBikeMayRide(graph.className(nearest.edge), graph.d.edges.flags[nearest.edge] & (EDGE.BIKE_F | EDGE.BIKE_B));
}

/**
 * Newtonovo chladnutí jídla v termobatohu. SZPI uvádí, že při rozvozu může teplota
 * pokrmu klesnout na 50 °C už během první hodiny; tau=5 400 s je záměrný herní
 * odhad v tomto řádu, nikoli měření konkrétního výrobku ani hygienické hodnocení.
 */
export function mealTemperature(seconds: number, insulated = true, ambientC = 20): number {
  const elapsed = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const ambient = Math.max(-30, Math.min(45, Number.isFinite(ambientC) ? ambientC : 20));
  const initial = Math.max(ambient, 76);
  const timeConstant = insulated ? 5400 : 1500;
  return Math.round(ambient + (initial - ambient) * Math.exp(-elapsed / timeConstant));
}

export function doorstepResult(base: number, left: number, limit: number, bumps: number, temp: number | null, realistic: boolean) {
  const freshnessPenalty = temp === null ? 0 : temp >= 60 ? 0 : temp > 50 ? 1 : 2;
  const quality = courierResult(base, left, limit, bumps + freshnessPenalty);
  const tip = realistic ? (quality.stars === 5 ? 13 : quality.stars === 4 ? 6 : 0) : quality.tip;
  return { ...quality, reward: quality.reward - quality.tip + tip, tip };
}

/** Původní návrh pořadí: vždy nejbližší dosud neobsloužené dveře.
 * Silniční graf pak spočítá délku jen pro vybrané úseky, nikoli všechny páry. */
export function nearestStops<T extends { x: number; z: number }>(start: { x: number; z: number }, stops: readonly T[]): T[] {
  const rest = [...stops], result: T[] = [];
  let from = start;
  while (rest.length) {
    const dist = (p: T) => (p.x - from.x) ** 2 + (p.z - from.z) ** 2;
    const i = rest.reduce((best,p,j) => dist(p) < dist(rest[best]) ? j : best, 0);
    const next = rest.splice(i,1)[0];
    result.push(next); from = next;
  }
  return result;
}

/** smyšlené číslo domu podle polohy (deterministicky) */
export function houseNumber(x: number, z: number): number {
  let h = Math.imul(Math.round(x * 7) ^ Math.imul(Math.round(z * 13), 2654435761), 1597334677) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return 1 + (h % 68);
}
