// Poloha a fáze Měsíce nad Prahou: hlavní členy Meeusovy teorie (Astronomical Algorithms, kap. 47), chyba do ~0,3°.
import { pragueUtcOffset, type SolarPos } from './sun';

const LAT = 50.0875;
const LON = 14.4213;
const RAD = Math.PI / 180;

export interface MoonPos extends SolarPos {
  /** osvětlená část kotouče 0–1 (0 nov, 1 úplněk) */
  lit: number;
  /** dorůstá (nov → úplněk) */
  waxing: boolean;
}

const sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD);
const norm = (d: number) => ((d % 360) + 360) % 360;

/** Měsíc v okamžiku `ms` (UTC, Date.UTC) */
export function moonAt(ms: number): MoonPos {
  const d = ms / 86400000 + 2440587.5 - 2451545, T = d / 36525;
  // střední délka, elongace, anomálie Slunce a Měsíce, argument šířky
  const L = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T;
  const Ms = 357.5291092 + 35999.0502909 * T, M = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  const lon = L + 6.288774 * sin(M) + 1.274027 * sin(2 * D - M) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * M) - 0.185116 * sin(Ms)
    - 0.114332 * sin(2 * F) + 0.058793 * sin(2 * D - 2 * M) + 0.057066 * sin(2 * D - Ms - M) + 0.053322 * sin(2 * D + M)
    + 0.045758 * sin(2 * D - Ms) - 0.040923 * sin(Ms - M) - 0.03472 * sin(D) - 0.030383 * sin(Ms + M);
  const lat = 5.128122 * sin(F) + 0.280602 * sin(M + F) + 0.277693 * sin(M - F) + 0.173237 * sin(2 * D - F)
    + 0.055413 * sin(2 * D - M + F) + 0.046271 * sin(2 * D - M - F);
  const dist = 385000.56 - 20905.355 * cos(M) - 3699.111 * cos(2 * D - M) - 2955.968 * cos(2 * D) - 569.925 * cos(2 * M);
  const sunLon = 280.46646 + 36000.76983 * T + 1.914602 * sin(Ms) + 0.019993 * sin(2 * Ms);
  // rovníkové souřadnice a hodinový úhel v Praze
  const eps = 23.439291 - 0.0130042 * T;
  const sd = sin(lat) * cos(eps) + cos(lat) * sin(eps) * sin(lon), dec = Math.asin(sd) / RAD;
  const ra = Math.atan2(sin(lon) * cos(eps) - Math.tan(lat * RAD) * sin(eps), cos(lon)) / RAD;
  const ha = 280.46061837 + 360.98564736629 * d + LON - ra;
  const se = sin(LAT) * sd + cos(LAT) * cos(dec) * cos(ha);
  const azimuth = Math.atan2(sin(ha), cos(ha) * sin(LAT) - Math.tan(dec * RAD) * cos(LAT)) + Math.PI;
  // paralaxa: z povrchu Země je Měsíc až o 1° níž než z jejího středu
  const geo = Math.asin(Math.max(-1, Math.min(1, se)));
  const elevation = geo - Math.asin(6378.14 / dist) * Math.cos(geo);
  const cosPsi = cos(lat) * cos(lon - sunLon);
  return { elevation, azimuth, lit: (1 - cosPsi) / 2, waxing: norm(lon - sunLon) < 180 };
}

/** Měsíc pro pražský místní čas (měsíc 0–11, hodiny od půlnoci), stejně jako `solarPosition` */
export function moonPosition(year: number, month: number, day: number, hourLocal: number): MoonPos {
  return moonAt(Date.UTC(year, month, day) + (hourLocal - pragueUtcOffset(year, month, day, hourLocal)) * 3600000);
}

/** měsíční světlo 0–1: čtvrť svítí asi šestinou úplňku (ve skutečnosti desetinou), u obzoru slábne */
export function moonLight(m: MoonPos): number {
  const e = m.elevation / RAD, h = Math.min(1, Math.max(0, (e - 0.5) / 14.5));
  return m.lit ** 2.6 * h * (2 - h);
}
