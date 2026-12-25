// Holešovice (#1123): hala 22 Pražské tržnice a centrum současného umění. Čistá data a logika bez three.js:
// otevírací doby, vchody, sezónní nabídka a rozmístění stánků; místnosti staví odložený `holesoviceRooms.ts`.
import type { Day, Hours, VenueInfo } from './calendar';
import type { Landmark } from '../data/landmarks';
import { t, tIn, type TKey } from '../i18n';

const weekday = (day: Day): number => day.wd ?? new Date(day.y, day.m - 1, day.d).getDay();
const isDay = (day: Day, y: number, m: number, d: number): boolean => day.y === y && day.m === m && day.d === d;

/** Uzel OSM `tourism=museum` galerie: obecný vchod do muzea nahradí vlastní pokladna. */
export const ART_CENTRE_POI = 475376666;
export const ART_CENTRE_PRICE = 360;

/**
 * Hala 22: Po–Pá 7:30–17:00, So 7:30–14:00, v neděli zavřeno (holesovickatrznice.cz/hala-22, ověřeno 23. 12. 2026).
 * Výjimky kolem svátků 2026/27 jsou zveřejněné; v dalších letech platí jen 24.–26. 12., 31. 12. a 1. 1. (odhad).
 */
export function marketHallHours(day: Day): Hours | null {
  const wd = weekday(day);
  if (day.m === 12 && (day.d === 25 || day.d === 26) || day.m === 1 && day.d === 1 || wd === 0) return null;
  if (day.m === 12 && day.d === 24) return { open: 7.5, close: 12 };
  return { open: 7.5, close: wd === 6 || day.m === 12 && day.d === 31 ? 14 : 17 };
}

/**
 * Centrum současného umění: Út–Ne 11–19 (dox.cz/navstivte-nas, ověřeno 23. 12. 2026). Mimořádně otevřeno
 * v pondělí 28. 12. 2026; 24.–25. 12. zavřeno. Silvestr a Nový rok web neuvádí, bereme je jako zavřené (odhad).
 */
export function artCentreHours(day: Day): Hours | null {
  if (day.m === 12 && (day.d === 24 || day.d === 25 || day.d === 31) || day.m === 1 && day.d === 1) return null;
  if (weekday(day) === 1 && !isDay(day, 2026, 12, 28)) return null;
  return { open: 11, close: 19 };
}

export const HOLESOVICE_IDS = ['marketHall', 'artCentre'] as const;
export type HolesoviceId = (typeof HOLESOVICE_IDS)[number];
export const isHolesoviceVisit = (id: string): id is HolesoviceId => HOLESOVICE_IDS.some(v => v === id);

/** Hala 22 (OSM 24400000) má vchod ve východním průčelí do pěšího korza Holešovická. */
export const MARKET_HALL = { lat: 50.10014, lon: 14.44556 } as const;
export const ART_CENTRE = { lat: 50.10679, lon: 14.44755 } as const;
export const HOLESOVICE_DOORS = [
  { venue: 'marketHall', ...MARKET_HALL, interior: 'market-hall', snap: true },
] as const;

export const HOLESOVICE_VENUES: Record<HolesoviceId, VenueInfo> = {
  marketHall: {
    get name() { return t('market.name'); }, get visitorInfo() { return t('market.visitor'); },
    price: 0, hours: marketHallHours, source: 'https://www.holesovickatrznice.cz/hala-22',
    get ticket() { return tIn('cs', 'market.free'); }, get ticketEn() { return tIn('en', 'market.free'); },
  },
  artCentre: {
    get name() { return t('gallery.name'); }, get visitorInfo() { return t('gallery.visitor'); },
    price: ART_CENTRE_PRICE, hours: artCentreHours, source: 'https://www.dox.cz/navstivte-nas',
    get ticket() { return tIn('cs', 'gallery.ticket'); }, get ticketEn() { return tIn('en', 'gallery.ticket'); },
  },
};

export const HOLESOVICE_LANDMARKS: Landmark[] = [
  { id: 'prazska-trznice', ...MARKET_HALL, kind: 'landmark', photo: 150,
    get name() { return t('market.landmark'); }, get info() { return t('market.landmarkInfo'); } },
];

// ---------- nabídka ----------

export interface MarketItem {
  key: TKey;
  price: number;
  /** barva zboží v bednách */
  color: string;
}
export type StallKind = 'vegetables' | 'fruit' | 'bakery' | 'cheese' | 'honey' | 'flowers' | 'snacks';

interface Produce extends MarketItem { kind: 'vegetables' | 'fruit'; months: readonly number[] }
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
/**
 * České ovoce a zelenina podle měsíce sklizně nebo skladování. Ceny za kus, svazek nebo balení jsou odhad,
 * hala je nezveřejňuje.
 */
const PRODUCE: readonly Produce[] = [
  { kind: 'vegetables', key: 'market.item.potatoes', price: 45, color: '#b08a4f', months: ALL },
  { kind: 'vegetables', key: 'market.item.carrots', price: 30, color: '#e07a26', months: ALL },
  { kind: 'vegetables', key: 'market.item.cabbage', price: 40, color: '#9fbf74', months: [1, 2, 3, 9, 10, 11, 12] },
  { kind: 'vegetables', key: 'market.item.asparagus', price: 90, color: '#7ea35a', months: [4, 5, 6] },
  { kind: 'vegetables', key: 'market.item.radishes', price: 25, color: '#c5304f', months: [4, 5, 6] },
  { kind: 'vegetables', key: 'market.item.tomatoes', price: 60, color: '#cf3423', months: [7, 8, 9] },
  { kind: 'vegetables', key: 'market.item.pumpkin', price: 70, color: '#e08a1e', months: [9, 10, 11] },
  { kind: 'fruit', key: 'market.item.apples', price: 45, color: '#c7462f', months: [1, 2, 3, 4, 8, 9, 10, 11, 12] },
  { kind: 'fruit', key: 'market.item.pears', price: 55, color: '#b9b548', months: [1, 8, 9, 10, 11, 12] },
  { kind: 'fruit', key: 'market.item.strawberries', price: 95, color: '#d8232f', months: [5, 6] },
  { kind: 'fruit', key: 'market.item.cherries', price: 90, color: '#7d1028', months: [6, 7] },
  { kind: 'fruit', key: 'market.item.apricots', price: 75, color: '#eda042', months: [7, 8] },
  { kind: 'fruit', key: 'market.item.plums', price: 50, color: '#4c3166', months: [8, 9] },
  { kind: 'fruit', key: 'market.item.grapes', price: 70, color: '#6d7f3a', months: [9, 10] },
];
const FIXED: Record<Exclude<StallKind, 'vegetables' | 'fruit'>, readonly MarketItem[]> = {
  bakery: [{ key: 'market.item.bread', price: 75, color: '#9a6231' }, { key: 'market.item.kolac', price: 35, color: '#d8a95b' }],
  cheese: [{ key: 'market.item.goatCheese', price: 85, color: '#f1ead6' }, { key: 'market.item.farmCheese', price: 110, color: '#e2bd58' }],
  honey: [{ key: 'market.item.honey', price: 180, color: '#c47d18' }],
  flowers: [{ key: 'market.item.bouquet', price: 160, color: '#d5698c' }],
  snacks: [{ key: 'item.sausage', price: 95, color: '#8b4229' }, { key: 'item.coffee', price: 60, color: '#ece7dc' }],
};

/** co má stánek daného druhu v daném měsíci; ovoce v květnu a červnu jen jahody a třešně, nikdy prázdný stánek */
export function stallGoods(kind: StallKind, month: number): readonly MarketItem[] {
  if (kind !== 'vegetables' && kind !== 'fruit') return FIXED[kind];
  return PRODUCE.filter(p => p.kind === kind && p.months.includes(month));
}

// ---------- rozmístění ----------

/** Vnitřek haly (m): výřez dlouhé třílodní haly, vchod na jižním konci místnosti (+z). */
export const HALL = { hw: 11, hl: 26, eaves: 5.2, ridge: 9.4, lantern: 2.2 } as const;
export interface Stall { x: number; z: number; /** strana zákazníka: +1 = k +x */ face: 1 | -1; kind: StallKind; wall: boolean }
export const STALL_W = 4.2;
const PITCH = 5;
/** Příčná ulička uprostřed haly spojuje obě podélné. */
const ROWS = [-20, -15, -10, -5, 5, 10, 15] as const;
const ORDER: readonly StallKind[] = ['vegetables', 'fruit', 'bakery', 'vegetables', 'cheese', 'fruit', 'honey', 'vegetables', 'flowers', 'snacks'];

export function marketStalls(): Stall[] {
  const out: Stall[] = [];
  ROWS.forEach((z, row) => {
    for (const [col, x, face, wall] of [[0, -8.2, 1, true], [1, -1.9, -1, false], [2, 1.9, 1, false], [3, 8.2, -1, true]] as const) {
      out.push({ x, z, face, wall, kind: ORDER[(row * 3 + col * 7) % ORDER.length] });
    }
  });
  return out;
}

/** Sloupy stojí v mezerách mezi krajními stánky. */
export const marketColumns = (): { x: number; z: number }[] =>
  ROWS.flatMap(z => [-7.3, 7.3].map(x => ({ x, z: z + PITCH / 2 })));

/** Místa, jejichž půdorysy visí ve výstavním sále: střed výřezu a klíč popisku. */
export const PLANS = [
  { key: 'gallery.plan.oldTown', lat: 50.0875, lon: 14.4213 },
  { key: 'gallery.plan.vinohrady', lat: 50.0755, lon: 14.4375 },
  { key: 'gallery.plan.dejvice', lat: 50.1004, lon: 14.3956 },
  { key: 'gallery.plan.market', lat: 50.0999, lon: 14.4449 },
] as const satisfies readonly { key: TKey; lat: number; lon: number }[];
/** polovina strany čtvercového výřezu (m) */
export const PLAN_HALF = 200;

/** Ořízne obrys budovy na čtverec ±`half` (Sutherland–Hodgman); prázdné pole = celý mimo. */
export function clipRing(ring: ArrayLike<number>, cx: number, cz: number, half: number): [number, number][] {
  let pts: [number, number][] = [];
  for (let i = 0; i + 1 < ring.length; i += 2) pts.push([ring[i] - cx, ring[i + 1] - cz]);
  for (const [axis, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) {
    const dist = (p: [number, number]) => half - sign * p[axis];
    const next: [number, number][] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], da = dist(a), db = dist(b);
      if (da >= 0) next.push(a);
      if ((da >= 0) !== (db >= 0)) { const u = da / (da - db); next.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); }
    }
    pts = next;
  }
  return pts.length < 3 ? [] : pts;
}
