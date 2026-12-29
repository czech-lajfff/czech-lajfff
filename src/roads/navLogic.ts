// Logika GPS navigace bez three.js: manévry z trasy, projekce polohy na trasu a hlasové pokyny (cs/en).
import { tIn, getLanguage, type Lang } from '../i18n';
import { formatDistance as formatSharedDistance, formatNumber } from '../i18n/core';

export type TurnType = 'straight' | 'slight_left' | 'slight_right' | 'left' | 'right' | 'sharp_left' | 'sharp_right' | 'uturn' | 'arrive';

export interface Maneuver {
  /** vzdálenost od začátku trasy (m) */
  s: number;
  type: TurnType;
  /** název ulice, do které se odbočuje */
  street?: string;
  x: number;
  z: number;
}

/** úhel odbočení (rad, kladný = vpravo) mezi směry příjezdu a odjezdu (x = východ, z = jih) */
export function turnAngle(inH: number, outH: number): number {
  // směr 0 = jih, π/2 = východ, π = sever: jedu na sever (π) a odbočím na východ (π/2) = vpravo, změna −π/2
  let d = outH - inH;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return -d;
}

export function classifyTurn(angle: number): TurnType {
  const a = Math.abs(angle) * 180 / Math.PI;
  const right = angle > 0;
  if (a < 25) return 'straight';
  if (a < 60) return right ? 'slight_right' : 'slight_left';
  if (a < 130) return right ? 'right' : 'left';
  if (a < 165) return right ? 'sharp_right' : 'sharp_left';
  return 'uturn';
}

/** směr polyline (atan2) v okolí vzdálenosti s: od s − back do s + fwd */
export function headingAt(points: ArrayLike<number>, cum: ArrayLike<number>, s0: number, s1: number): number {
  const a = pointAtS(points, cum, s0), b = pointAtS(points, cum, s1);
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

export function pointAtS(points: ArrayLike<number>, cum: ArrayLike<number>, s: number): [number, number] {
  const n = cum.length;
  if (s <= 0) return [points[0], points[1]];
  if (s >= cum[n - 1]) return [points[(n - 1) * 2], points[(n - 1) * 2 + 1]];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const l = cum[hi] - cum[lo] || 1;
  const t = (s - cum[lo]) / l;
  return [points[lo * 2] + (points[hi * 2] - points[lo * 2]) * t, points[lo * 2 + 1] + (points[hi * 2 + 1] - points[lo * 2 + 1]) * t];
}

/**
 * Manévry na trase: v uzlech mezi kroky (choice = je to křižovatka s volbou) se změří úhel odbočení.
 * Rovně se hlásí jen při změně názvu ulice na křižovatce. Na konci je vždy „arrive“.
 */
export function buildManeuvers(points: ArrayLike<number>, cum: ArrayLike<number>, junctions: { s: number; choice: boolean; street?: string; prevStreet?: string }[]): Maneuver[] {
  const out: Maneuver[] = [];
  const L = cum[cum.length - 1];
  for (const j of junctions) {
    if (!j.choice || j.s < 3 || j.s > L - 3) continue;
    const inH = headingAt(points, cum, j.s - 12, j.s - 1);
    const outH = headingAt(points, cum, j.s + 1, j.s + 12);
    const type = classifyTurn(turnAngle(inH, outH));
    if (type === 'straight') continue;
    const [x, z] = pointAtS(points, cum, j.s);
    const prev = out[out.length - 1];
    // dvě odbočky těsně za sebou (rozdělená vozovka) → jedna
    if (prev && j.s - prev.s < 12 && prev.type !== 'arrive') { prev.street = j.street ?? prev.street; continue; }
    out.push({ s: j.s, type, street: j.street, x, z });
  }
  const [x, z] = pointAtS(points, cum, L);
  out.push({ s: L, type: 'arrive', x, z });
  return out;
}

/**
 * Projekce bodu na trasu v okně kolem předchozího postupu (aby se trasa nepřeskočila při křížení sama sebe).
 * Vrací vzdálenost podél trasy a kolmou vzdálenost.
 */
export function projectOnRoute(points: ArrayLike<number>, cum: ArrayLike<number>, x: number, z: number, hint = 0, window = 300, accept?: (i:number)=>boolean): { s: number; dist: number } {
  let best = { s: hint, dist: Infinity };
  const n = cum.length;
  for (let i = 0; i < n - 1; i++) {
    if (accept && !accept(i)) continue;
    if (cum[i + 1] < hint - window || cum[i] > hint + window) continue;
    const ax = points[i * 2], az = points[i * 2 + 1], bx = points[i * 2 + 2], bz = points[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best.dist) best = { s: cum[i] + Math.sqrt(l2) * t, dist: d };
  }
  return best;
}

/** zaokrouhlení vzdálenosti pro hlasový pokyn */
export function roundDistance(d: number): number {
  if (d < 30) return 0;
  if (d < 250) return Math.round(d / 50) * 50;
  if (d < 1000) return Math.round(d / 100) * 100;
  return Math.round(d / 500) * 500;
}

/** vzdálenost na displeji (zaokrouhleno na 10 m): „350 m“, „2,3 km“ (en „2.3 km“); mezera před jednotkou je nedělitelná */
export function formatDistance(d: number, lang: Lang = getLanguage()): string {
  // kilometry až od surového kilometru: 995 m se zaokrouhlí na 1000 m, ne na 1,0 km
  if (d >= 1000) return formatSharedDistance(d, lang);
  return `${Math.max(0, Math.round(d / 10) * 10)}\u00a0m`;
}

/**
 * Panel posledního úseku: do cíle zbývá právě délka trasy, vzdálenost tu proto stojí jen jednou. Na malém displeji se
 * `.nav-more` schová a zůstane jen ona. `name` už bez značek HTML.
 */
export function lastLegHtml(name: string, mode: string, left: number, min: number, lang: Lang = getLanguage()): string {
  const dist = `</span><b>${formatDistance(left, lang)}</b><span class="nav-more">`;
  return `<span class="nav-more">${tIn(lang, 'nav.target', { name })}<br></span><small><span class="nav-more">${tIn(lang, 'nav.last', { mode, dist, min })}</span></small>`;
}

/** mluvená vzdálenost: „200 metrů“, „1 kilometr“, „1,5 kilometru“ (en „200 metres“, „1.5 kilometres“) */
export function spokenDistance(d: number, lang: Lang = getLanguage()): string {
  const r = roundDistance(d);
  if (r < 1000) return tIn(lang, 'nav.say.m', { count: r });
  const km = r / 1000;
  // plurál podle hodnoty, číslo podle jazyka (desetinná čárka v češtině)
  return tIn(lang, 'nav.say.km', { count: km }).replace(String(km), formatNumber(km, lang, 1));
}

export const TURN_ICON: Record<TurnType, string> = {
  straight: '⬆', slight_left: '⬉', slight_right: '⬈', left: '⬅', right: '➡', sharp_left: '↙', sharp_right: '↘', uturn: '⮌', arrive: '◆',
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Mluvený pokyn v jazyce rozhraní: „Za 200 metrů odbočte vpravo do ulice Národní.“ / „Odbočte vlevo.“ / „Jste v cíli.“
 * (en „In 200 metres, turn right onto Národní.“). Názvy ulic zůstávají česky.
 */
export function phrase(m: Maneuver, dist: number | null, lang: Lang = getLanguage()): string {
  const now = dist === null || roundDistance(dist) === 0;
  if (m.type === 'arrive') return now ? tIn(lang, 'nav.say.arrived') : tIn(lang, 'nav.say.arriveIn', { dist: spokenDistance(dist, lang) });
  const verb = tIn(lang, `nav.verb.${m.type}`);
  const street = m.street && m.type !== 'uturn' ? tIn(lang, 'nav.say.onto', { street: m.street }) : '';
  if (now) return cap(tIn(lang, 'nav.say.now', { verb, street }));
  return tIn(lang, 'nav.say.in', { dist: spokenDistance(dist, lang), verb, street });
}

/** prahy hlášení podle režimu: předběžné a těsně před manévrem (m) */
export function announceDistances(mode: 'car' | 'bike' | 'foot'): { far: number; near: number } {
  return mode === 'car' ? { far: 250, near: 50 } : mode === 'bike' ? { far: 120, near: 30 } : { far: 60, near: 15 };
}
