import type { KeyValueStore } from '../settings/Settings';

/** Hráč už jednou spustil simulaci s viditelným oznámením, že se počasí stahuje z Open-Meteo. */
export const WEATHER_NOTICE_KEY = 'prague-life-weather-notice';

export function weatherNoticeSeen(store: KeyValueStore | null): boolean {
  try { return store?.getItem(WEATHER_NOTICE_KEY) === '1'; } catch { return false; }
}

export function markWeatherNotice(store: KeyValueStore | null): void {
  try { store?.setItem(WEATHER_NOTICE_KEY, '1'); } catch { /* plné nebo zakázané úložiště: oznámení se ukáže znovu */ }
}
