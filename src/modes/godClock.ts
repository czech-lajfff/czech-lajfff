import { pragueOffset } from '../core/GameTime';
import { isGodGravity, type GodGravity } from './godPhysics';
import { WEATHER_TYPES, type WeatherType } from '../city/weatherModel';

export interface GodClock {
  epoch: number;
  rate: number;
  live?: boolean;
  weather?: WeatherType;
  /** Multiplier of each quality preset's existing vehicle budget. */
  trafficDensity: number;
  pedestrianDensity: number;
  greenWave: boolean;
  transitEnabled: boolean;
  gravity?: GodGravity;
  slippery?: boolean;
}
export const validRate = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 600;
export const validDensity = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 3;

export const GOD_DEFAULTS = {
  trafficDensity: 1,
  pedestrianDensity: 1,
  greenWave: false,
  transitEnabled: true,
} as const;

/** Provozní stropy božského posuvníku hustoty podle zvolené kvality obrazu. */
export function densityLimitForQuality(quality: 'low' | 'medium' | 'high' | 'ultra' | 'custom'): number {
  return quality === 'low' ? 100 : quality === 'medium' ? 200 : 300;
}

export function readClock(raw: unknown): GodClock | undefined {
  if (!raw || typeof raw !== 'object' || !('epoch' in raw) || !('rate' in raw)) return;
  if (typeof raw.epoch !== 'number' || !Number.isFinite(raw.epoch) || raw.epoch < 0 || raw.epoch >= Date.UTC(9999, 0) || !validRate(raw.rate)) return;
  const data = raw as Record<string, unknown>;
  const { live, weather } = data;
  if (live !== undefined && typeof live !== 'boolean') return;
  if (weather !== undefined && !WEATHER_TYPES.includes(weather as WeatherType)) return;
  return {
    epoch: raw.epoch,
    rate: raw.rate,
    ...(live === undefined ? {} : { live }),
    ...(weather === undefined ? {} : { weather: weather as WeatherType }),
    trafficDensity: validDensity(data.trafficDensity) ? data.trafficDensity : GOD_DEFAULTS.trafficDensity,
    pedestrianDensity: validDensity(data.pedestrianDensity) ? data.pedestrianDensity : GOD_DEFAULTS.pedestrianDensity,
    greenWave: data.greenWave === true,
    transitEnabled: data.transitEnabled !== false,
    ...(isGodGravity(data.gravity) ? { gravity: data.gravity } : {}),
    ...(data.slippery === true ? { slippery: true } : {}),
  };
}

/** Možné okamžiky pražské místní minuty: žádný na jaře, dva na podzim. */
export function localInstants(value: string): number[] {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return [];
  const local = Date.parse(value + ':00Z');
  if (!(local >= 0 && local < Date.UTC(9999, 0)) || new Date(local).toISOString().slice(0, 16) !== value) return [];
  return [2, 1].map(h => local - h * 3600000).filter(ms => ms >= 0 && ms + pragueOffset(ms) === local);
}
