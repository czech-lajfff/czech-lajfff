// Stahování skutečného počasí z Open-Meteo (https://open-meteo.com, data CC BY 4.0). Dotaz má pevné souřadnice
// Staroměstského náměstí, polohu hráče hra neposílá. Bez sítě nebo při chybě hra pokračuje s klimatickým modelem.
import { SNOW_HISTORY_H } from './winterParkLogic';
import { ORIGIN } from '../geo/proj';
import type { KeyValueStore } from '../settings/Settings';
import { parseOpenMeteo, readCached, type RealWeather } from './realWeather';

export const WEATHER_CACHE_KEY = 'prague-life-weather';
/** obnova po 15 minutách, po chybě další pokus za 5 minut */
const REFRESH = 900, RETRY = 300;
const TIMEOUT_MS = 8000;

const FIELDS = 'temperature_2m,rain,showers,snowfall,snow_depth,weather_code,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
/** Historie kvůli povrchu a oblevě, 30 h dopředu na předpověď. */
export const WEATHER_URL = `https://api.open-meteo.com/v1/forecast?latitude=${ORIGIN.lat}&longitude=${ORIGIN.lon}&current=${FIELDS}&hourly=${FIELDS}`
  + `&past_hours=${SNOW_HISTORY_H}&forecast_hours=30&wind_speed_unit=ms&timeformat=unixtime&timezone=GMT`;

export interface FeedDeps {
  store: KeyValueStore | null;
  fetch?: (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;
  online?: () => boolean;
}

export class WeatherFeed {
  data: RealWeather | null = null;
  private next = 0;
  private request?: AbortController;

  cancel(): void {
    this.request?.abort();
    this.request = undefined;
  }

  constructor(private deps: FeedDeps) {
    try {
      this.data = readCached(JSON.parse(deps.store?.getItem(WEATHER_CACHE_KEY) ?? 'null'));
    } catch { /* poškozená mezipaměť */ }
    if (this.data) this.next = this.data.fetchedAt + REFRESH;
  }

  /** volat průběžně; `now` = skutečný čas (s od 1. 1. 1970). Dotaz běží na pozadí a nikdy nevyhodí chybu. */
  tick(now: number): Promise<void> | null {
    // hodiny počítače posunuté zpět nesmí obnovu zastavit
    if (this.request || (now < this.next && this.next - now <= REFRESH)) return null;
    if (!(this.deps.online?.() ?? navigator.onLine)) return null;
    const abort = this.request = new AbortController();
    return this.load(now, abort).then(ok => {
      if (this.request !== abort) return;
      this.request = undefined;
      this.next = now + (ok ? REFRESH : RETRY);
    });
  }

  private async load(now: number, abort: AbortController): Promise<boolean> {
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const get = this.deps.fetch ?? ((u: string, i: RequestInit) => fetch(u, i));
      const res = await get(WEATHER_URL, { signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      const data = res.ok ? parseOpenMeteo(await res.json(), now) : null;
      if (!data || abort.signal.aborted) return false;
      this.data = data;
      try { this.deps.store?.setItem(WEATHER_CACHE_KEY, JSON.stringify(data)); } catch { /* plné úložiště */ }
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
