// Vyhlídkový let vrtulníkem (#1123): trasa, provoz a podmínky. Čistá data a logika bez three.js.
// Podklady (ověřeno 23. 12. 2026): let-vrtulnikem.cz/praha – čtyřmístný vrtulník z letiště Letňany, celoročně, let
// závisí na počasí, cena na webu není. Cena je proto odhad: 20 min × 200 Kč za minutu a osobu, což je plná cena
// podílu na nákladech podle kudyznudy.cz/aktivity/let-vrtulnikem (jiný provozovatel). Skutečný let trvá 60 minut
// a míří i na Karlštejn mimo mapu, tady je okruh jen nad Prahou. Provozní hodiny a mez větru jsou odhad.
import type { Day, Hours, VenueInfo } from './calendar';
import { sunTimes } from '../city/sun';
import { pointInRing } from '../core/util';
import { toLatLon, toLocal } from '../geo/proj';
import { t, tIn } from '../i18n';

export const HELICOPTER_FARE = 4000;
export const HELICOPTER_SECONDS = 20 * 60;
/** Nad hladinou Vltavy (m): nejméně 300 m nad nejvyšším místem trasy včetně zástavby. */
export const HELICOPTER_ALTITUDE = 500;
export const HELICOPTER_MAX_WIND = 12;

/** Od 9 h, poslední let přistane do západu slunce, nejpozději v 18 h. */
export function helicopterHours(day: Day): Hours | null {
  const close = Math.min(18, sunTimes(day.y, day.m - 1, day.d).set);
  return { open: 9, close, lastEntry: Math.floor((close - HELICOPTER_SECONDS / 3600) * 4) / 4 };
}

export interface HelicopterWeather { windMs: number; rain: number; snow: number; visibilityScale: number; thunder: boolean }
export type HelicopterUnavailable = 'wind' | 'precipitation' | 'visibility' | 'storm';
export function helicopterUnavailable(w: HelicopterWeather): HelicopterUnavailable | null {
  if (w.thunder) return 'storm';
  if (!Number.isFinite(w.windMs) || w.windMs > HELICOPTER_MAX_WIND) return 'wind';
  if (w.snow > 0.05 || w.rain > 0.25) return 'precipitation';
  return w.visibilityScale < 0.6 ? 'visibility' : null;
}

/** Zakázaný prostor LKP1 Pražský hrad (AIP ČR, ENR 5.1, ověřeno 23. 12. 2026): zem až 4 000 ft AMSL, nepřetržitě. */
export const LKP1: readonly number[] = [
  [50.098041, 14.410436], [50.093511, 14.415950], [50.087722, 14.409767],
  [50.084027, 14.408600], [50.088344, 14.387347], [50.094277, 14.388269],
].flatMap(([lat, lon]) => toLocal(lat, lon));
export const insideLkp1 = (x: number, z: number): boolean => pointInRing(x, z, LKP1 as number[]);

/** Okruh od Letňan přes Vítkov, Vyšehrad, Podolí, Strahov, Dejvice, Letnou a Staré Město zpět. */
const WAYPOINTS: readonly (readonly [number, number])[] = [
  [4600, -4550], [3750, -3700], [3000, -2100], [1900, -300], [900, 900], [0, 2500], [-750, 4200], [-1900, 3700], [-2100, 1900],
  [-3300, 900], [-4200, -900], [-3300, -2300], [-1300, -2600], [150, -1500], [500, -200], [900, 1000], [2300, 1400],
  [3900, 700], [4900, -1200], [5350, -2800], [5250, -4000],
];
const STEPS = 24;

interface Route { x: Float64Array; z: Float64Array; s: Float64Array; length: number }
function buildRoute(): Route {
  const n = WAYPOINTS.length, total = n * STEPS;
  const x = new Float64Array(total + 1), z = new Float64Array(total + 1), s = new Float64Array(total + 1);
  const spline = (k: number, i: number, u: number): number => {
    const [a, b, c, d] = [-1, 0, 1, 2].map(j => WAYPOINTS[(i + j + n) % n][k]);
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
  };
  for (let j = 0; j <= total; j++) {
    const i = Math.floor(j / STEPS) % n, u = (j % STEPS) / STEPS;
    x[j] = spline(0, i, u); z[j] = spline(1, i, u);
    if (j) s[j] = s[j - 1] + Math.hypot(x[j] - x[j - 1], z[j] - z[j - 1]);
  }
  return { x, z, s, length: s[total] };
}
let route: Route | undefined;
export const helicopterRouteLength = (): number => (route ??= buildRoute()).length;
export const helicopterSpeed = (): number => helicopterRouteLength() / HELICOPTER_SECONDS;

/** Poloha po `distance` metrech okruhu; na konci se vrací na začátek. */
export function helicopterRoutePoint(distance: number): { x: number; z: number } {
  const r = (route ??= buildRoute());
  const d = ((distance % r.length) + r.length) % r.length;
  let lo = 0, hi = r.s.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (r.s[mid] <= d) lo = mid; else hi = mid; }
  const u = (d - r.s[lo]) / Math.max(1e-6, r.s[hi] - r.s[lo]);
  return { x: r.x[lo] + (r.x[hi] - r.x[lo]) * u, z: r.z[lo] + (r.z[hi] - r.z[lo]) * u };
}

/** Kurz (0 = +z) a náklon do zatáčky z průběhu trati před strojem a za ním. */
export function helicopterAttitude(distance: number): { heading: number; bank: number } {
  const a = helicopterRoutePoint(distance - 60), b = helicopterRoutePoint(distance), c = helicopterRoutePoint(distance + 60);
  const before = Math.atan2(b.x - a.x, b.z - a.z), after = Math.atan2(c.x - b.x, c.z - b.z);
  const turn = Math.atan2(Math.sin(after - before), Math.cos(after - before));
  const v = helicopterSpeed();
  return { heading: before + turn / 2, bank: Math.atan(v * v * turn / 60 / 9.81) };
}

/** Sraz u metra Prosek: letiště Letňany leží těsně za hranou mapy, odvoz zajistí provozovatel (odhad). */
const [lat, lon] = toLatLon(5645, -3498);
export const HELICOPTER_DOORS = [{ venue: 'helicopter', lat, lon, checkAccess: true }] as const;
export const HELICOPTER_VENUES: Record<'helicopter', VenueInfo> = {
  helicopter: {
    get name() { return t('heli.name'); }, get visitorInfo() { return t('heli.visitor'); },
    price: HELICOPTER_FARE, hours: helicopterHours, source: 'https://www.let-vrtulnikem.cz/praha',
    get ticket() { return tIn('cs', 'heli.ticket'); }, get ticketEn() { return tIn('en', 'heli.ticket'); },
  },
};
