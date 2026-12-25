// Staroměstský orloj (F5 B2): čistá logika bez three.js – provozní hodiny průvodu, poloha ručiček, zvěrokruhu,
// Slunce a Měsíce na astronomickém ciferníku, natočení kalendářní desky a průběh průvodu apoštolů.
//
// Astronomický ciferník je stereografická projekce oblohy z jižního pólu do roviny rovníku (astroláb): střed je
// severní pól, obratník Raka, rovník a obratník Kozoroha jsou soustředné kružnice, obzor a hranice soumraku
// (Slunce 18° pod obzorem) jsou kružnice se středem na svislé ose. Nahoře je jih (poledne), vlevo východ (ORTUS),
// vpravo západ (OCCASUS); vše na ciferníku obíhá po směru hodinových ručiček. Úhly jsou po směru hodinových
// ručiček od svislice nahoru (bod v rovině ciferníku: x = r sin θ, y = r cos θ, x doprava, y nahoru).
import { smoothstep } from '../core/util';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
/** zeměpisná šířka orloje (Staroměstské náměstí) */
export const LAT = 50.087 * DEG;
/** sklon ekliptiky */
export const OBLIQUITY = 23.44 * DEG;

/**
 * Průvod apoštolů, zvonek a hláška `ui.orloj` jen v provozních hodinách. Zdroj: prague.eu (Prague City Tourism),
 * stránka Staroměstské radnice s orlojem
 * https://prague.eu/en/objevujte/old-town-hall-with-astronomical-clock-staromestska-radnice-s-orlojem/
 * („Every hour between 8 am and 11 pm, the twelve apostles appear.“), ověřeno 2. 12. 2026. Starší stránka orloje
 * na prague.eu (dnes nedostupná) a některé průvodce uvádějí 9–23 h; hra se drží platné oficiální stránky.
 */
export const ORLOJ_HOURS = { first: 8, last: 23 } as const;

/** true, když orloj v celou hodinu `hour` (0–23) spouští průvod */
export function orlojShows(hour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= ORLOJ_HOURS.first && h <= ORLOJ_HOURS.last;
}

/** stereografická projekce: vzdálenost bodu s deklinací `dec` od středu ciferníku (poloměr rovníku = 1) */
export const projR = (dec: number): number => Math.tan((Math.PI / 2 - dec) / 2);

/**
 * Almukantarát (kružnice stejné výšky `alt` nad obzorem) na ciferníku: střed na svislé ose `cy` (kladně nahoru)
 * a poloměr `r`, poloměr rovníku = 1. Obzor = alt 0, hranice soumraku = alt −18°.
 */
export function almucantar(alt: number, lat = LAT): { cy: number; r: number } {
  const k = Math.sin(lat) + Math.sin(alt);
  return { cy: Math.cos(lat) / k, r: Math.cos(alt) / k };
}

/**
 * Vzdálenost od středu ciferníku, ve které paprsek pod úhlem θ (po směru hodinových ručiček od svislice) protne
 * kružnici se středem (0, cy) a poloměrem r; střed ciferníku musí ležet uvnitř kružnice.
 */
export function rayToCircle(theta: number, cy: number, r: number): number {
  const c = Math.cos(theta);
  return cy * c + Math.sqrt(Math.max(0, cy * cy * c * c - cy * cy + r * r));
}

/** rektascenze a deklinace bodu ekliptiky s délkou `lambda` */
export function eclipticToEquatorial(lambda: number): { ra: number; dec: number } {
  return {
    ra: Math.atan2(Math.cos(OBLIQUITY) * Math.sin(lambda), Math.cos(lambda)),
    dec: Math.asin(Math.sin(OBLIQUITY) * Math.sin(lambda)),
  };
}

/** středoevropský letní čas v daný den (EU: poslední neděle v březnu až poslední neděle v říjnu) */
export function isPragueDst(y: number, m: number, d: number): boolean {
  if (m < 3 || m > 10) return false;
  if (m > 3 && m < 10) return true;
  const lastSunday = 31 - new Date(Date.UTC(y, m - 1, 31)).getUTCDay();
  return m === 3 ? d >= lastSunday : d < lastSunday;
}

/** pořadí dne v roce (1. ledna = 0) a délka roku */
export function dayOfYear(y: number, m: number, d: number): { day: number; days: number } {
  const day = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return { day, days: leap ? 366 : 365 };
}

/** stav orloje: úhly (po směru hodinových ručiček od svislice nahoru), poloměry v jednotkách poloměru rovníku */
export interface OrlojState {
  /** zlatá ručička se Sluncem: středoevropský čas na římských číslicích (poledne nahoře, půlnoc dole) */
  sun: number;
  /** vzdálenost Slunce od středu (posouvá se po ručičce podle deklinace) */
  sunR: number;
  /** natočení prstence zvěrokruhu (hvězdný čas); bod ekliptiky s délkou λ leží v rámci prstence pod úhlem −α(λ) */
  zodiac: number;
  /** ručička Měsíce a jeho vzdálenost od středu */
  moon: number;
  moonR: number;
  /** stáří Měsíce (elongace od Slunce): 0 nov, π úplněk */
  phase: number;
  /** natočení kalendářní desky: dnešní den nahoře pod ukazatelem */
  calendar: number;
}

/**
 * Stav orloje v datum y-m-d a místní (pražský) čas `hours` (0–24, včetně letního času). Ciferník ukazuje
 * středoevropský čas (v létě o hodinu méně). Poloha Slunce podle zjednodušených vzorců Astronomical Almanac
 * (přesnost ~0,01°), Měsíc jen se střední elongací (bez poruch, rozdíl do ~6°, na ciferníku nepoznatelné).
 */
export function orlojState(y: number, m: number, d: number, hours: number): OrlojState {
  const cet = hours - (isPragueDst(y, m, d) ? 1 : 0);
  // dny od J2000.0 (1. 1. 2000 12:00 UT), CET = UT + 1
  const n = (Date.UTC(y, m - 1, d) - Date.UTC(2000, 0, 1, 12)) / 86400000 + (cet - 1) / 24;
  const L = (280.46 + 0.9856474 * n) * DEG, g = (357.528 + 0.9856003 * n) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const sunEq = eclipticToEquatorial(lambda);
  const sun = norm(((cet - 12) / 24) * TAU);
  const zodiac = norm(sun + sunEq.ra);
  const elong = norm((297.8502 + 12.19074912 * n) * DEG);
  const moonEq = eclipticToEquatorial(lambda + elong);
  const { day, days } = dayOfYear(y, m, d);
  return {
    sun, sunR: projR(sunEq.dec), zodiac,
    moon: norm(zodiac - moonEq.ra), moonR: projR(moonEq.dec), phase: elong,
    calendar: norm(-(day / days) * TAU),
  };
}

/** úhel do intervalu [0, 2π) */
function norm(a: number): number { return ((a % TAU) + TAU) % TAU; }

/** délka průvodu (reálné sekundy; skutečný průvod trvá ~45 s) */
export const PROCESSION_S = 45;

/** póza pohyblivých dílů v čase t od odbití (t < 0 nebo po konci = klid) */
export interface ProcessionPose {
  /** otevření okének 0 (zavřeno) – 1 */
  shutter: number;
  /** otočení karuselů s apoštoly (0 – 2π, každý apoštol projde okénkem jednou) */
  carousel: number;
  /** Smrtka: zdvih paže se zvoncem (rad) a otočení přesýpacích hodin (0 – π) */
  deathArm: number;
  hourglass: number;
  /** Turek vrtí hlavou (rad kolem svislé osy), Lakomec kývá hlavou (rad kolem vodorovné osy), Marnivec se otáčí */
  turk: number;
  miser: number;
  vanity: number;
}

/**
 * Průběh průvodu: Smrtka zvoní a obrací přesýpací hodiny (0–4 s), okénka se otevřou (2–4 s), apoštolové projdou
 * okénky (4–38 s), okénka se zavřou (38–41 s); Turek, Lakomec a Marnivec se hýbou po celou dobu.
 */
export function processionPose(t: number): ProcessionPose {
  if (!(t >= 0 && t <= PROCESSION_S)) return { shutter: 0, carousel: 0, deathArm: 0, hourglass: 0, turk: 0, miser: 0, vanity: 0 };
  const live = smoothstep(0, 1, t) * (1 - smoothstep(PROCESSION_S - 3, PROCESSION_S, t));
  return {
    shutter: smoothstep(2, 4, t) * (1 - smoothstep(38, 41, t)),
    carousel: smoothstep(4, 38, t) * TAU,
    deathArm: t < 6 ? 0.5 * Math.sin((t / 6) * Math.PI * 6) ** 2 : 0,
    // hodiny jsou souměrné: po konci průvodu skok z π na 0 není vidět
    hourglass: smoothstep(0.5, 2.5, t) * Math.PI,
    turk: 0.45 * Math.sin(t * 2.2) * live,
    miser: 0.25 * Math.sin(t * 3) ** 2 * live,
    vanity: 0.5 * Math.sin(t * 0.9) * live,
  };
}
