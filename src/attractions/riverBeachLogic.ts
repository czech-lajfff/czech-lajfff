// Žluté lázně v Podolí (#1123): letní areál u Vltavy. Čistá data a logika bez three.js.
// Provoz a vstupné: prague.eu a zlutelazne.cz (ověřeno 23. 12. 2026): květen až září denně 9–22, dospělý 150 Kč.
// Přesný první a poslední den sezóny web neuvádí, bereme celé měsíce (odhad). Obvod OSM 179556339, písčité hřiště
// OSM 179556325, břeh OSM 26327057, plovoucí molo OSM 1569685809 a 1569685810. Pořadí částí (volejbal, travnatá pláž,
// občerstvení, molo, dětský koutek s brouzdališti) je podle plánu areálu na zlutelazne.cz/areal; přesná místa,
// počty kusů, pokladna a schodiště do vody jsou odhad.
import type { Day, Hours, VenueInfo } from './calendar';
import type { Landmark } from '../data/landmarks';
import type { SeatWeather } from '../city/seatLogic';
import { toLatLon } from '../geo/proj';
import { smoothstep } from '../core/util';
import { t, tIn } from '../i18n';
import { SAND, U, V, ORIGIN_X, ORIGIN_Z, beachPoint } from './riverBeachSite';

export { SAND, beachPoint };

export const RIVER_BEACH_PRICE = 150;
export const riverBeachSeason = (month: number): boolean => month >= 5 && month <= 9;
export const riverBeachHours = (day: Day): Hours | null => riverBeachSeason(day.m) ? { open: 9, close: 22 } : null;

interface Piece { x: number; z: number; h: number }

/** Natočení, při kterém lokální +x modelu míří po proudu podél řeky (−u) a +z od řeky (+v). */
export const ALONG = Math.atan2(V[0], V[1]);

/** Čtyři kurty 16 × 8 m, sítě podél řeky. */
export const COURTS: readonly Piece[] = [8, 23, 38, 53].map(u => ({ ...beachPoint(u, SAND.v / 2), h: ALONG }));
export const NET = { width: 9, height: 2.43 } as const;

/** Lehátka na trávě mezi pískem a řekou a na louce proti proudu, nohama k vodě. */
export const LOUNGERS: readonly (Piece & { parasol: boolean })[] = [
  ...[-5, -9.5].flatMap(v => Array.from({ length: 10 }, (_, i) => ({ u: 6 + i * 5.2, v, parasol: i % 2 === 0 }))),
  ...[-1, 4, 9].flatMap(v => Array.from({ length: 6 }, (_, i) => ({ u: 72 + i * 4.6, v, parasol: i % 2 === 1 }))),
].map(({ u, v, parasol }) => ({ ...beachPoint(u, v), h: ALONG + Math.PI, parasol }));
export const LOUNGER_SEAT = 0.34;

export const SHOWERS: readonly Piece[] = [[65.5, 3], [67.5, 3], [132, 2], [134, 2]].map(([u, v]) => ({ ...beachPoint(u, v), h: ALONG }));

/** Občerstvení u cesty, pultem k řece, a stoly se slunečníky před ním. */
export const KIOSKS: readonly Piece[] = [92, 106].map(u => ({ ...beachPoint(u, 27.5), h: ALONG + Math.PI }));
export const KIOSK_HALF = [2.6, 1.3, 2.85] as const;
export const TABLES: readonly Piece[] = [86.5, 92.5, 98.5, 104.5, 110.5].flatMap(u => [16.5, 20.5].map(v => ({ ...beachPoint(u + (v > 18 ? 1.5 : 0), v), h: ALONG })));
export const TABLE_TENNIS: readonly Piece[] = [68, 73].map(u => ({ ...beachPoint(u, 24), h: ALONG }));
export const CABINS = { ...beachPoint(125, 27.5), h: ALONG + Math.PI, count: 5, width: 1.25, depth: 1.4, height: 2.3 } as const;

/** Oplocený dětský koutek na jižním konci; branka je ve straně k cestě. */
export const KIDS = { u0: 204, u1: 233, v0: 4, v1: 18, gate: [209, 212] } as const;
export const FENCE_H = 1;
export interface Pool { u: number; v: number; hu: number; hv: number }
export const POOLS: readonly Pool[] = [{ u: 226, v: 9.5, hu: 4.5, hv: 2.6 }, { u: 216.5, v: 8, hu: 2.6, hv: 2.2 }];
export const PLAY = {
  tower: { ...beachPoint(207, 13.5), h: ALONG + Math.PI }, swing: { ...beachPoint(217.5, 15), h: ALONG }, sandpit: { ...beachPoint(210.5, 6.5), h: ALONG },
} as const;

/** Plovoucí molo: lávka z břehu (`v` = horní konec na rovině nad svahem, kde navazuje na trávu) a příčná hlava. */
export const PIER = { u: 141, v: -2, half: 0.95, head: { v: -20.2, hu: 2.6, hv: 1.3 }, freeboard: 0.45, step: 0.6 } as const;
export interface DeckStep { v: number; y: number }
/** Lávka klesá rovnoměrně k plovoucí hlavě, nikde ale neleží pod terénem. */
export function pierSteps(level: number, groundAt: (v: number) => number): DeckStep[] {
  const end = PIER.head.v + PIER.head.hv, n = Math.round((PIER.v - end) / PIER.step), low = level + PIER.freeboard, top = groundAt(PIER.v) + 0.06;
  return Array.from({ length: n + 1 }, (_, i) => {
    const v = PIER.v + (end - PIER.v) * i / n;
    return { v, y: i === n ? low : Math.max(top + (low - top) * i / n, groundAt(v) + 0.06) };
  });
}
export function pierHeight(steps: readonly DeckStep[], x: number, z: number): number | undefined {
  const [u, v] = beachUv(x, z), du = Math.abs(u - PIER.u), { head } = PIER, last = steps[steps.length - 1];
  if (du <= head.hu && Math.abs(v - head.v) <= head.hv) return last.y;
  if (du > PIER.half || v > PIER.v || v < last.v) return undefined;
  const at = (PIER.v - v) / (PIER.v - last.v) * (steps.length - 1), i = Math.min(steps.length - 2, Math.floor(at));
  return steps[i].y + (steps[i + 1].y - steps[i].y) * (at - i);
}

/** Pokladna u cesty od nábřeží; hráč stojí před okénkem. */
export const BOOTH: Piece = { x: -522, z: 4300, h: -0.35 };
export const BOOTH_HALF = [1.5, 1.1, 2.6] as const;
export const DESK = { x: BOOTH.x + Math.sin(BOOTH.h) * 2, z: BOOTH.z + Math.cos(BOOTH.h) * 2 };

/** Schodiště do vody: horní hrana na břehu a směr k řece. */
export const STAIRS = { x: -579.6, z: 4301.2, dx: -0.969, dz: -0.248, half: 2, tread: 0.45, rise: 0.17, below: 1 } as const;

/** Poloha v osách areálu: `u` proti proudu, `v` od řeky. */
export function beachUv(x: number, z: number): [number, number] {
  const dx = x - ORIGIN_X, dz = z - ORIGIN_Z;
  return [dx * U[0] + dz * U[1], dx * V[0] + dz * V[1]];
}

/** Obvod areálu, kde platí vstupné. */
export function inRiverBeach(x: number, z: number): boolean {
  const [u, v] = beachUv(x, z);
  return u > -2 && u < 235 && v > -22 && v < (u < 200 ? 29.5 : 26);
}

export interface StairStep { s: number; y: number }
/** Stupně od břehu do hloubky `below` pod hladinou; nikde neleží pod terénem `groundAt(s)`. */
export function stairSteps(top: number, level: number, groundAt: (s: number) => number): StairStep[] {
  const steps: StairStep[] = [];
  let y = top;
  for (let s = 0; s < 40; s += STAIRS.tread) {
    const ground = Math.max(groundAt(s), groundAt(s + STAIRS.tread));
    y = Math.max(ground + 0.04, steps.length ? y - STAIRS.rise : top);
    steps.push({ s, y });
    if (y <= level - STAIRS.below) break;
  }
  return steps;
}
export function stairHeight(steps: readonly StairStep[], x: number, z: number): number | undefined {
  const dx = x - STAIRS.x, dz = z - STAIRS.z, s = dx * STAIRS.dx + dz * STAIRS.dz;
  if (s < 0 || Math.abs(dx * STAIRS.dz - dz * STAIRS.dx) > STAIRS.half) return undefined;
  return steps[Math.floor(s / STAIRS.tread)]?.y;
}

/** Podíl obsazených lehátek: jen za tepla a sucha, nejvíc odpoledne. */
export function loungerOccupancy(day: Day, hour: number, w: SeatWeather): number {
  const h = riverBeachHours(day);
  if (!h || hour < h.open || hour >= h.close || Math.max(w.rain, w.snow) >= 0.03) return 0;
  const warm = smoothstep(18, 27, w.temp);
  const peak = 0.12 + 0.68 * Math.exp(-(((hour - 15) / 3.2) ** 2));
  return warm * peak * (1 - smoothstep(19.5, 21.5, hour));
}

const desk = toLatLon(DESK.x, DESK.z);
export const RIVER_BEACH_DOORS = [{ venue: 'riverBeach', lat: desk[0], lon: desk[1] }] as const;
export const RIVER_BEACH_VENUES: Record<'riverBeach', VenueInfo> = {
  riverBeach: {
    get name() { return t('beach.name'); }, get visitorInfo() { return t('beach.visitor'); },
    price: RIVER_BEACH_PRICE, hours: riverBeachHours, source: 'https://prague.eu/cs/objevujte/zlute-lazne/',
    get ticket() { return tIn('cs', 'beach.ticket'); }, get ticketEn() { return tIn('en', 'beach.ticket'); },
    closedNote: day => riverBeachSeason(day.m) ? null : t('beach.season'),
  },
};
export const RIVER_BEACH_LANDMARKS: Landmark[] = [
  { id: 'zlute-lazne', lat: desk[0], lon: desk[1], kind: 'landmark', photo: 100,
    get name() { return t('beach.name'); }, get info() { return t('beach.info'); } },
];
