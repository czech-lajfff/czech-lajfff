// Čistá logika počasí: klimatické pravděpodobnosti pro Prahu, sled počasí, plynulé přechody, teplota.
import { t } from '../i18n';

export type WeatherType = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'wind';
export const WEATHER_TYPES: WeatherType[] = ['clear', 'cloudy', 'fog', 'rain', 'snow', 'wind'];

/** podrobnější popis skutečného počasí (realWeather.ts); provoz a lidé se řídí šesti typy `WeatherType` */
export type WeatherKind = WeatherType | 'partly' | 'overcast' | 'drizzle' | 'sleet' | 'thunder';

/** název počasí v aktuálním jazyce */
export const weatherLabel = (w: WeatherKind): string => t(`weather.${w}`);
export const WEATHER_ICON: Record<WeatherKind, string> = {
  clear: '☀️', cloudy: '☁️', fog: '🌫️', rain: '🌧️', snow: '🌨️', wind: '💨',
  partly: '⛅', overcast: '☁️', drizzle: '🌦️', sleet: '🌨️', thunder: '⛈️',
};

/** ikona počasí: jasno v noci (Slunce pod obzorem) = Měsíc místo Slunce */
export function weatherIcon(type: WeatherKind, night: boolean): string {
  if (night && type === 'clear') return '🌙';
  if (night && type === 'partly') return '☁️';
  return WEATHER_ICON[night && type === 'drizzle' ? 'rain' : type];
}

/**
 * Pravděpodobnost typu počasí v daném měsíci (clear, cloudy, fog, rain, snow, wind).
 * Odhad podle klimatických normálů Prahy (ČHMÚ, Klementinum a Ruzyně 1991–2020): v zimě
 * kolem 45–60 h slunce za měsíc a časté inverze s mlhou, v létě přes 230 h slunce a přeháňky,
 * sněžení zhruba od listopadu do března.
 */
export const CLIMATE: number[][] = [
  /* led */ [0.12, 0.45, 0.14, 0.07, 0.14, 0.08],
  /* úno */ [0.15, 0.42, 0.10, 0.09, 0.14, 0.10],
  /* bře */ [0.22, 0.38, 0.06, 0.15, 0.07, 0.12],
  /* dub */ [0.30, 0.35, 0.03, 0.20, 0.02, 0.10],
  /* kvě */ [0.34, 0.32, 0.02, 0.24, 0.00, 0.08],
  /* čer */ [0.38, 0.30, 0.01, 0.25, 0.00, 0.06],
  /* čvc */ [0.42, 0.28, 0.01, 0.23, 0.00, 0.06],
  /* srp */ [0.42, 0.30, 0.02, 0.21, 0.00, 0.05],
  /* zář */ [0.36, 0.34, 0.06, 0.17, 0.00, 0.07],
  /* říj */ [0.24, 0.38, 0.13, 0.16, 0.01, 0.08],
  /* lis */ [0.12, 0.46, 0.17, 0.14, 0.04, 0.07],
  /* pro */ [0.10, 0.46, 0.16, 0.10, 0.10, 0.08],
];

/** průměrné denní maximum a minimum teploty (°C) v centru Prahy po měsících */
export const CLIMATE_TEMP: [number, number][] = [
  [2, -3], [4, -2], [9, 1], [15, 5], [20, 9], [23, 13], [25, 14], [25, 14], [20, 10], [14, 6], [7, 2], [3, -1],
];

/** vylosuje typ podle měsíčního rozdělení (u = rovnoměrné číslo 0–1) */
export function pickWeather(month: number, u: number): WeatherType {
  const p = CLIMATE[((month % 12) + 12) % 12];
  let acc = 0;
  for (let i = 0; i < p.length; i++) {
    acc += p[i];
    if (u < acc) return WEATHER_TYPES[i];
  }
  return 'cloudy';
}

export interface WeatherSegment {
  /** absolutní herní hodina začátku (den * 24 + hodina) */
  start: number;
  type: WeatherType;
  /** denní odchylka teploty (°C) */
  dt: number;
}

/** pravděpodobnost, že počasí po skončení úseku zůstane stejné */
const PERSIST = 0.4;

/**
 * Prodlouží sled počasí do hodiny `until`. Úseky trvají 3–9 herních hodin.
 * monthAt(absHour) vrátí měsíc 0–11, tempAt odhadne teplotu (sníh jen v mrazu, déšť jen nad nulou).
 */
export function extendSegments(segs: WeatherSegment[], until: number, rnd: () => number, monthAt: (absHour: number) => number, from = 0): void {
  if (!segs.length) segs.push({ start: from, type: pickWeather(monthAt(from), rnd()), dt: (rnd() - 0.5) * 5 });
  let last = segs[segs.length - 1];
  let end = last.start + 3 + rnd() * 6;
  while (end < until + 12) {
    const m = monthAt(end);
    let type = rnd() < PERSIST ? last.type : pickWeather(m, rnd());
    const [hi, lo] = CLIMATE_TEMP[m];
    const mean = (hi + lo) / 2 + last.dt;
    if (type === 'snow' && mean > 3) type = 'rain';
    if (type === 'rain' && mean < -1) type = 'snow';
    const dayChange = Math.floor(end / 24) !== Math.floor(last.start / 24);
    const seg = { start: end, type, dt: dayChange ? last.dt * 0.5 + (rnd() - 0.5) * 4 : last.dt };
    segs.push(seg);
    last = seg;
    end = seg.start + 3 + rnd() * 6;
  }
}

/** index úseku platného v hodině h (binární hledání) */
export function segmentAt(segs: WeatherSegment[], h: number): number {
  let lo = 0, hi = segs.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (segs[m].start <= h) lo = m; else hi = m - 1;
  }
  return lo;
}

export interface WeatherParams {
  /** oblačnost 0–1 */
  cloud: number;
  /** hustota mlhy 0–1 */
  fog: number;
  rain: number;
  snow: number;
  /** síla větru 0–1 */
  wind: number;
}

export const WEATHER_PARAMS: Record<WeatherType, WeatherParams> = {
  clear: { cloud: 0.08, fog: 0, rain: 0, snow: 0, wind: 0.15 },
  cloudy: { cloud: 0.8, fog: 0.12, rain: 0, snow: 0, wind: 0.3 },
  fog: { cloud: 0.7, fog: 0.9, rain: 0, snow: 0, wind: 0.04 },
  rain: { cloud: 1, fog: 0.35, rain: 1, snow: 0, wind: 0.45 },
  snow: { cloud: 0.95, fog: 0.45, rain: 0, snow: 1, wind: 0.3 },
  wind: { cloud: 0.45, fog: 0, rain: 0, snow: 0, wind: 1 },
};

/** délka přechodu mezi úseky v herních hodinách (konec úseku plynule přechází do dalšího) */
export const TRANSITION_H = 1.5;

/** plynulé parametry v hodině h: v posledních TRANSITION_H hodinách úseku se míchají s dalším */
export function paramsAt(segs: WeatherSegment[], h: number): WeatherParams & { type: WeatherType; next: WeatherType; blend: number } {
  const i = segmentAt(segs, h);
  const cur = segs[Math.max(0, i)];
  const nxt = segs[i + 1] ?? cur;
  const end = nxt === cur ? Infinity : nxt.start;
  const t = Math.max(0, Math.min(1, (h - (end - TRANSITION_H)) / TRANSITION_H));
  const blend = t * t * (3 - 2 * t);
  const a = WEATHER_PARAMS[cur.type], b = WEATHER_PARAMS[nxt.type];
  const mix = (k: keyof WeatherParams) => a[k] + (b[k] - a[k]) * blend;
  return { cloud: mix('cloud'), fog: mix('fog'), rain: mix('rain'), snow: mix('snow'), wind: mix('wind'), type: blend > 0.5 ? nxt.type : cur.type, next: nxt.type, blend };
}

/** teplota (°C) v herní hodině: denní chod (minimum kolem 6:00, maximum kolem 15:00), oblačnost tlumí amplitudu */
export function temperatureAt(month: number, hourOfDay: number, cloud: number, dayOffset: number): number {
  const [hi, lo] = CLIMATE_TEMP[month];
  const mean = (hi + lo) / 2 + dayOffset;
  const amp = ((hi - lo) / 2) * (1 - 0.55 * cloud);
  const phase = Math.cos(((hourOfDay - 15) / 24) * Math.PI * 2);
  // asymetrie: rychlejší oteplení dopoledne, pomalé ochlazení večer
  return mean + amp * phase;
}

/** předpověď po krocích (pro aplikaci Počasí) */
export function forecast(segs: WeatherSegment[], fromHour: number, steps: number, stepH: number, monthAt: (absHour: number) => number): { hour: number; type: WeatherType; temp: number }[] {
  const out: { hour: number; type: WeatherType; temp: number }[] = [];
  for (let k = 0; k < steps; k++) {
    const h = fromHour + k * stepH;
    const p = paramsAt(segs, h);
    const seg = segs[Math.max(0, segmentAt(segs, h))];
    out.push({ hour: h, type: p.type, temp: Math.round(temperatureAt(monthAt(h), ((h % 24) + 24) % 24, p.cloud, seg.dt)) });
  }
  return out;
}

/** hustota chodců a provozu podle počasí (1 = beze změny) */
export function weatherCrowdFactor(p: Pick<WeatherParams, 'rain' | 'snow' | 'fog' | 'wind'>): number {
  return Math.max(0.3, 1 - 0.45 * p.rain - 0.3 * p.snow - 0.12 * p.fog - 0.1 * Math.max(0, p.wind - 0.5));
}

/** přilnavost silnice pro vozidla (1 = sucho), mírný vliv */
export function roadGrip(wet: number, snowCover: number): number {
  return Math.max(0.55, 1 - 0.2 * wet - 0.4 * snowCover);
}


/** led na malé stojaté vodě 0–1: nádrž zamrzne za mrazu pod −1 °C (celá kolem −5 °C) a drží, dokud kolem leží sníh */
export function pondIce(temp: number, snowCover: number): number {
  const ramp = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));
  return Math.max(ramp(-temp, 1, 5), ramp(snowCover, 0.05, 0.3));
}
