// Základní hodinový tarif řidiče autobusu DPP od 1. 1. 2026 (příloha KS, bod 2.1).
export const BUS_HOURLY = 269.50;
export const DUTY_SECONDS = 8 * 3600;

/** Linky s celou obousměrnou trasou v mapě lze převzít jako silniční službu. */
export function roadDriverKind(mode: string, short: string): 'bus' | 'trolleybus' | null {
  if (mode === 'bus' && /^[12]\d{2}$/.test(short)) return 'bus';
  if (mode === 'trolleybus' && /^5\d{1,2}$/.test(short)) return 'trolleybus';
  return null;
}

/** Pro osmihodinovou službu musí protisměr navazovat na konečnou v obou směrech. */
export function isReverseRun(
  a: { routeId: string; from: string; to: string },
  b: { routeId: string; from: string; to: string },
): boolean {
  return a.routeId === b.routeId && a.from === b.to && a.to === b.from;
}

/** Relativní časy reprezentativního spoje GTFS, nikoliv odhad z délky silnice. */
export function busTimes(stops: readonly { t?: number }[]): number[] | null {
  const times = stops.map(s => s.t ?? NaN);
  if (times.length < 2 || times.some((n, i) => !Number.isFinite(n) || (i > 0 && n < times[i - 1]))) return null;
  return times.map(n => n - times[0]);
}

/** Proplácí se odpracovaná doba, nejvýš plán obsloužených úseků; stání na konečné nevydělává. */
export const paidSeconds = (worked: number, credited: number): number => Math.max(0, Math.min(worked, credited, DUTY_SECONDS));
export function busPay(worked: number, credited: number): number {
  return Math.round(BUS_HOURLY * paidSeconds(worked, credited) / 3600);
}

/**
 * Hodinový tarif lanovkáře (Kč). Smlouva DPP ho samostatně neuvádí: patří k provoznímu a obslužnému personálu (příloha KS
 * od 1. 1. 2026, bod 2.2, stupně 164,50–387,30 Kč). Šestý stupeň je odhad.
 */
export const FUNICULAR_HOURLY = 250.20;
export const funicularPay = (worked: number, credited: number): number => Math.round(FUNICULAR_HOURLY * paidSeconds(worked, credited) / 3600);

/** Vedení v jízdním pruhu GTFS, bez bočního posunu stojícího vozu. */
export function steerBus(offset: number, steer: number, travel: number): number {
  return Math.max(-1.5, Math.min(0.9, offset + steer * travel * 0.14));
}

/** Odchylka na trase interpolovaná mezi dvěma skutečnými časy GTFS. */
export function busDelay(elapsed: number, at: number, previous: number, remaining: number, distance: number): number {
  const fraction = distance > 0 ? Math.max(0, Math.min(1, remaining / distance)) : 0;
  return elapsed - at + fraction * (at - previous);
}
