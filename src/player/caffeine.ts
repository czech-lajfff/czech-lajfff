/**
 * Kofeinový profil pro jednu obvyklou porci kávy. Časy jsou skutečné sekundy
 * z GameTime.abs; model popisuje subjektivní bdělost, ne hladinu v krvi.
 */
export const CAFFEINE_PROFILE_VERSION = 1 as const;
export const CAFFEINE_ONSET_SECONDS = 15 * 60;
export const CAFFEINE_PEAK_SECONDS = 45 * 60;
export const CAFFEINE_HALF_LIFE_SECONDS = 4 * 60 * 60;
export const CAFFEINE_SLEEP_DELAY_SECONDS = 9 * 60;
const ESPRESSO_REFERENCE_MG = 70;
const MIN_EFFECT = 0.01;
const MAX_AGE_SECONDS = CAFFEINE_PEAK_SECONDS
  + CAFFEINE_HALF_LIFE_SECONDS * Math.log2(1 / MIN_EFFECT);

const caffeineByDrink: Readonly<Record<string, number>> = {
  'item.espresso': 70,
  'item.cappuccino': 70,
  'item.coffee': 96,
  'item.tea': 45, // černý čaj 0,2 l; EFSA (2015) počítá 50 mg na šálek 220 ml
};

export interface CaffeineEvent { at: number; caffeineMg: number }
export interface CaffeineState { profile: typeof CAFFEINE_PROFILE_VERSION; events: CaffeineEvent[] }

export function caffeineForDrink(key: string): number | undefined {
  return caffeineByDrink[key];
}

export function readCaffeine(value?: unknown): CaffeineState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { profile: CAFFEINE_PROFILE_VERSION, events: [] };
  const raw = value as { profile?: unknown; events?: unknown };
  if (raw.profile !== CAFFEINE_PROFILE_VERSION || !Array.isArray(raw.events))
    return { profile: CAFFEINE_PROFILE_VERSION, events: [] };
  const events = raw.events.flatMap((item): CaffeineEvent[] => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const event = item as { at?: unknown; caffeineMg?: unknown };
    return typeof event.at === 'number' && Number.isFinite(event.at) && event.at >= 0
      && typeof event.caffeineMg === 'number' && Number.isFinite(event.caffeineMg)
      && event.caffeineMg > 0 && event.caffeineMg <= 150
      ? [{ at: event.at, caffeineMg: event.caffeineMg }]
      : [];
  });
  return { profile: CAFFEINE_PROFILE_VERSION, events };
}

/** Zahodí jen záznamy pod hranicí zobrazovaného účinku; budoucí čas zachová. */
export function compactCaffeine(state: CaffeineState, now: number): CaffeineState {
  if (!state.events.some(({ at }) => now >= at && now - at > MAX_AGE_SECONDS)) return state;
  return {
    profile: CAFFEINE_PROFILE_VERSION,
    events: state.events.filter(({ at }) => now < at || now - at <= MAX_AGE_SECONDS),
  };
}

/** Přidá záznam jen za známý nápoj; běžná hra nikdy nezobrazuje množství kofeinu. `share` = vypitý díl porce. */
export function drinkCaffeine(state: CaffeineState, now: number, key: string, share = 1): CaffeineState {
  const caffeineMg = caffeineForDrink(key);
  if (caffeineMg === undefined || !Number.isFinite(now) || now < 0) return state;
  const compacted = compactCaffeine(state, now);
  return { ...compacted, events: [...compacted.events, { at: now, caffeineMg: caffeineMg * share }] };
}

function eventAlertness(event: CaffeineEvent, now: number): number {
  const elapsed = now - event.at;
  if (elapsed < CAFFEINE_ONSET_SECONDS || elapsed < 0 || elapsed > MAX_AGE_SECONDS) return 0;
  const curve = elapsed <= CAFFEINE_PEAK_SECONDS
    ? (elapsed - CAFFEINE_ONSET_SECONDS) / (CAFFEINE_PEAK_SECONDS - CAFFEINE_ONSET_SECONDS)
    : 2 ** (-(elapsed - CAFFEINE_PEAK_SECONDS) / CAFFEINE_HALF_LIFE_SECONDS);
  return curve * event.caffeineMg / ESPRESSO_REFERENCE_MG;
}

/**
 * Nárůst modelové bdělosti: 15–45 min; poté poločas 4 h. Opakované kávy se
 * skládají a výsledek se omezuje na 100 %, aby nešlo o herní „power-up“.
 */
export function caffeineAlertness(state: CaffeineState, now: number): number {
  if (!Number.isFinite(now)) return 0;
  return Math.min(1, state.events.reduce((sum, event) => sum + eventAlertness(event, now), 0));
}

/** Přibližná dodatečná doba usínání; nejde o individuální předpověď. */
export function caffeineSleepDelaySeconds(state: CaffeineState, now: number): number {
  return Math.round(CAFFEINE_SLEEP_DELAY_SECONDS * caffeineAlertness(state, now));
}
