// Vlastní model průběhu maratonu (minuty od půlnoci): stálé tempo prvního a posledního běžce, délka 42,195 km.
// Nejde o mezičasy ani rozpis pořadatele; první vyráží v 8:00, poslední o 15 minut později.
export const MARATHON_OFFICIAL_KM = 42.195;
const FIRST = { start: 8 * 60, pace: 3 } as const; // cíl v 10:07, blízko světové špičky
const LAST = { start: 8 * 60 + 15, pace: 9.6 } as const; // cíl v 15:00, čas 6 h 45 min

function splitAt(km: number): [number, number] {
  const k = Math.max(0, Math.min(MARATHON_OFFICIAL_KM, km));
  return [FIRST.start + FIRST.pace * k, LAST.start + LAST.pace * k];
}

/** Očekávaný průběh na kilometru pro percentil pole běžců (0 = první, 1 = poslední). */
export function marathonRunnerMinute(km: number, percentile: number): number {
  const [first, last] = splitAt(km), p = Math.max(0, Math.min(1, percentile));
  return first + (last - first) * p;
}

/** Km, na kterém je běžec v dané minutě; null znamená před startem nebo po cíli. */
export function marathonRunnerKmAt(minute: number, percentile: number): number | null {
  const start = marathonRunnerMinute(0, percentile), finish = marathonRunnerMinute(MARATHON_OFFICIAL_KM, percentile);
  if (minute < start || minute > finish) return null;
  let lo = 0, hi = MARATHON_OFFICIAL_KM;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (marathonRunnerMinute(mid, percentile) < minute) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Percentil právě přítomného běžce na kilometru; null, pokud tam ještě nedorazil nebo už proběhl. */
export function marathonRunnerPercentileAt(km: number, minute: number): number | null {
  const [first, last] = splitAt(km);
  if (minute < first || minute > last || last <= first) return null;
  return (minute - first) / (last - first);
}

/** Místní tempo v minutách na kilometr pro hustotu a běžeckou fázi. */
export function marathonPaceMinPerKm(km: number, percentile: number): number {
  const lo = Math.max(0, km - 0.1), hi = Math.min(MARATHON_OFFICIAL_KM, km + 0.1);
  return (marathonRunnerMinute(hi, percentile) - marathonRunnerMinute(lo, percentile)) / Math.max(0.001, hi - lo);
}

/** Závodní koridor se uzavírá 10 minut před prvním a otevírá 5 minut po posledním průběhu. */
export function marathonRoadClosedAtMinute(minute: number, courseKm: number): boolean {
  const km = Math.max(0, Math.min(MARATHON_OFFICIAL_KM, courseKm));
  const [first, last] = splitAt(km);
  return minute >= first - 10 && minute < last + 5;
}
