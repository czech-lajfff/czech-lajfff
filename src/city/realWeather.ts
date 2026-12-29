// Skutečné počasí v Praze z odpovědi Open-Meteo (čistá logika): řada vzorků v čase, jejich převod na parametry hry
// a stav povrchu. Stahování a mezipaměť řeší weatherFeed.ts.
import type { WeatherKind, WeatherParams, WeatherType } from './weatherModel';
import { solarPosition } from './sun';
import { clamp01, surfaceDryingRate } from './surfaceWater';

/** stav počasí v čase `t` (s od 1. 1. 1970 UTC) */
export interface WeatherSample {
  t: number;
  /** °C */
  temp: number;
  /** oblačnost 0–1 */
  cloud: number;
  /** déšť mm/h */
  rain: number;
  /** nový sníh cm/h */
  snow: number;
  /** výška sněhu cm */
  depth: number;
  /** dohlednost m */
  vis: number;
  /** rychlost větru a nárazů m/s */
  wind: number;
  gust: number;
  /** odkud vítr vane, ° od severu po směru hodin */
  dir: number;
  /** kód počasí WMO */
  code: number;
}

export interface RealWeather {
  /** čas stažení (s od 1. 1. 1970 UTC) */
  fetchedAt: number;
  /** vzorky seřazené podle času */
  samples: WeatherSample[];
}

/** data starší než tohle už hra nebere jako skutečné počasí */
export const MAX_AGE = 6 * 3600;
/** větší mezeru mezi vzorky nejde poctivě dopočítat */
const MAX_GAP = 3 * 3600;

type Raw = Record<string, unknown>;
const isObj = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);

/** vzorek z polí odpovědi; `perHour` převádí úhrn za interval na hodinu. Bez času, teploty nebo oblačnosti null. */
function readSample(get: (key: string) => unknown, perHour: number): WeatherSample | null {
  const n = (key: string, def: number): number => { const v = get(key); return typeof v === 'number' && Number.isFinite(v) ? v + 0 : def; }; // + 0: API vrací i −0
  const t = n('time', NaN), temp = n('temperature_2m', NaN), cloud = n('cloud_cover', NaN);
  if (!Number.isFinite(t) || !Number.isFinite(temp) || !Number.isFinite(cloud)) return null;
  const wind = Math.max(0, n('wind_speed_10m', 2));
  return {
    t, temp, cloud: clamp01(cloud / 100),
    rain: Math.max(0, n('rain', 0) + n('showers', 0)) * perHour,
    snow: Math.max(0, n('snowfall', 0)) * perHour,
    depth: Math.max(0, n('snow_depth', 0)) * 100,
    vis: Math.max(0, n('visibility', 20000)),
    wind, gust: Math.max(wind, n('wind_gusts_10m', 0)),
    dir: ((n('wind_direction_10m', 270) % 360) + 360) % 360,
    code: n('weather_code', 0),
  };
}

/** odpověď API → řada vzorků (hodinové hodnoty a mezi nimi současný stav); nečitelná odpověď = null */
export function parseOpenMeteo(raw: unknown, fetchedAt: number): RealWeather | null {
  if (!isObj(raw) || !isObj(raw.hourly) || !Array.isArray(raw.hourly.time)) return null;
  const hourly = raw.hourly;
  let samples: WeatherSample[] = [];
  for (let i = 0; i < (hourly.time as unknown[]).length; i++) {
    const s = readSample((k) => (Array.isArray(hourly[k]) ? (hourly[k] as unknown[])[i] : undefined), 1);
    if (s) samples.push(s);
  }
  if (isObj(raw.current)) {
    const cur = raw.current, interval = typeof cur.interval === 'number' && cur.interval > 0 ? cur.interval : 3600;
    const now = readSample((k) => cur[k], 3600 / interval);
    // současný stav má přednost před předpovědí na tutéž chvíli
    if (now) samples = [...samples.filter((s) => Math.abs(s.t - now.t) >= 600), now];
  }
  samples.sort((a, b) => a.t - b.t);
  return samples.length >= 2 ? { fetchedAt, samples } : null;
}

function isCachedWeather(raw: Raw): raw is Raw & RealWeather {
  if (typeof raw.fetchedAt !== 'number' || !Array.isArray(raw.samples) || raw.samples.length < 2) return false;
  const keys: (keyof WeatherSample)[] = ['t', 'temp', 'cloud', 'rain', 'snow', 'depth', 'vis', 'wind', 'gust', 'dir', 'code'];
  return raw.samples.every((s, i, all) => isObj(s) && keys.every((k) => Number.isFinite(s[k])) && (i === 0 || (s.t as number) > ((all[i - 1] as Raw).t as number)));
}

/** řada z mezipaměti (localStorage): jen úplná a číselná data */
export function readCached(raw: unknown): RealWeather | null {
  return isObj(raw) && isCachedWeather(raw) ? raw : null;
}

/** počasí v čase `t` mezi sousedními vzorky; mimo rozsah řady null */
export function sampleAt(r: RealWeather, t: number): WeatherSample | null {
  const s = r.samples;
  if (t < s[0].t || t > s[s.length - 1].t) return null;
  let i = 0;
  while (i < s.length - 2 && s[i + 1].t <= t) i++;
  const a = s[i], b = s[i + 1];
  if (b.t - a.t > MAX_GAP) return null;
  if (b.t <= a.t) return { ...a };
  const k = (t - a.t) / (b.t - a.t);
  const mix = (key: keyof WeatherSample): number => a[key] + (b[key] - a[key]) * k;
  const turn = ((b.dir - a.dir + 540) % 360) - 180;
  return {
    t, temp: mix('temp'), cloud: mix('cloud'), rain: mix('rain'), snow: mix('snow'), depth: mix('depth'), vis: mix('vis'),
    wind: mix('wind'), gust: mix('gust'), dir: (a.dir + turn * k + 360) % 360, code: (k < 0.5 ? a : b).code,
  };
}

/** čerstvá data pokrývající čas `t`? */
export function usable(r: RealWeather | null, t: number): r is RealWeather {
  return !!r && t - r.fetchedAt < MAX_AGE && t > r.fetchedAt - 3600 && sampleAt(r, t) !== null;
}

/** srážky, které už jsou vidět */
const TRACE = 0.05;

/** slovní popis vzorku (aplikace Počasí, ikona) */
export function kindOf(s: WeatherSample): WeatherKind {
  if (s.code >= 95) return 'thunder';
  const rain = s.rain >= TRACE, snow = s.snow >= TRACE;
  if (rain && snow) return 'sleet';
  if (snow) return 'snow';
  if (rain) return s.rain < 0.5 ? 'drizzle' : 'rain';
  if (s.vis < 1000) return 'fog';
  if (s.wind >= 8 || s.gust >= 14) return 'wind';
  return s.cloud < 0.2 ? 'clear' : s.cloud < 0.6 ? 'partly' : s.cloud < 0.9 ? 'cloudy' : 'overcast';
}

/** druh počasí, podle kterého se řídí provoz */
export function typeOf(kind: WeatherKind, temp: number): WeatherType {
  switch (kind) {
    case 'partly': return 'clear';
    case 'overcast': return 'cloudy';
    case 'drizzle': case 'thunder': return 'rain';
    case 'sleet': return temp < 1 ? 'snow' : 'rain';
    default: return kind;
  }
}

/** dohled bez mlhy v metrech a jeho zkrácení deštěm a sněhem (Weather.apply) */
export const CLEAR_VIS = 3200;
export const precipVis = (rain: number, snow: number): number => (1 - rain * 0.55) * (1 - snow * 0.6);

/**
 * Parametry hry. Déšť 8 mm/h (silný) a sníh 2 cm/h (husté sněžení) = 1, slabší podle odmocniny, aby bylo mrholení
 * vidět. Mlha doplní to, co z dohlednosti nezkrátily srážky. Vítr 12 m/s (silný) nebo nárazy 18 m/s (bouřlivé) = 1.
 */
export function realParams(s: WeatherSample): WeatherParams {
  const rain = s.rain < TRACE ? 0 : clamp01(Math.sqrt(s.rain / 8)), snow = s.snow < TRACE ? 0 : clamp01(Math.sqrt(s.snow / 2));
  const fog = clamp01((1 - Math.min(1, s.vis / CLEAR_VIS / precipVis(rain, snow))) / 0.96);
  return { cloud: s.cloud, fog, rain, snow, wind: clamp01(Math.max(s.wind / 12, s.gust / 18)) };
}

/** Opačný převod: parametry klimatického modelu jako vzorek počasí (společné počasí skupiny bez stažených dat, #1226). */
export function modelSample(t: number, p: WeatherParams, temp: number, snowCover: number, blow: { x: number; y: number }): WeatherSample {
  return {
    t, temp, cloud: p.cloud, rain: 8 * p.rain ** 2, snow: 2 * p.snow ** 2, depth: snowCover * FULL_SNOW_CM,
    vis: p.fog > 0 ? (1 - p.fog * 0.96) * CLEAR_VIS * precipVis(p.rain, p.snow) : 20000,
    wind: p.wind * 12, gust: p.wind * 18, dir: ((Math.atan2(-blow.x, blow.y) * 180) / Math.PI + 360) % 360, code: 0,
  };
}

/** směr, kam vítr vane, jako jednotkový vektor (x = východ, z = jih) */
export function windVector(dir: number): [number, number] {
  const a = (dir * Math.PI) / 180;
  return [-Math.sin(a), Math.cos(a)];
}

/** mokro a sníh na zemi za `dh` hodin při daném počasí a teplotě (společné i pro klimatický model) */
export function stepSurface(
  s: { wet: number; snowCover: number }, p: WeatherParams, temp: number, dh: number,
  sunElevation = 0, windMs = p.wind * 12,
): void {
  // Déšť nasytí povrch za desítky minut; voda pak ubývá úměrně zbytku filmu, teplu, větru a ozáření.
  const drying = surfaceDryingRate(temp, windMs, sunElevation, p.cloud);
  s.wet = clamp01(s.wet + dh * (p.rain * 2.2 + p.snow * 0.3 * (temp > 0 ? 1 : 0) - drying * (1 - p.rain)));
  // Tání ubírá sníh na zemi i při dalším sněžení, nový sníh se do pokrývky přičítá zvlášť.
  const melt = temp > 0 ? 0.12 * temp : 0;
  s.snowCover = clamp01(s.snowCover + dh * (p.snow * (temp < 1.5 ? 0.35 : 0.05) - melt - p.rain * 0.3));
}

/** souvislá bílá plocha od ~6 cm sněhu */
const FULL_SNOW_CM = 6;

/** povrch v čase `t`: od začátku řady sucho a změřená výška sněhu, pak podle srážek; sníh nikdy pod změřenou výškou */
export function surfaceAt(r: RealWeather, t: number): { wet: number; snowCover: number } {
  const out = { wet: 0, snowCover: clamp01(r.samples[0].depth / FULL_SNOW_CM) };
  const step = 900;
  for (let x = r.samples[0].t; x < t; x += step) {
    const s = sampleAt(r, x);
    if (s) {
      const local = pragueDateTime(x);
      const elevation = solarPosition(local.year, local.month - 1, local.day, local.hour).elevation;
      stepSurface(out, realParams(s), s.temp, Math.min(step, t - x) / 3600, elevation, s.wind);
    }
  }
  out.snowCover = Math.max(out.snowCover, clamp01((sampleAt(r, t)?.depth ?? 0) / FULL_SNOW_CM));
  return out;
}

const pragueDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Místní pražský kalendářní čas pro výpočet ozáření historického vzorku počasí. */
function pragueDateTime(epochSeconds: number): { year: number; month: number; day: number; hour: number } {
  const parts = pragueDateFormatter.formatToParts(new Date(epochSeconds * 1000));
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour') + part('minute') / 60 };
}
