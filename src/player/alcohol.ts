// Herní odhad, ne kalkulačka pro řízení. Čas v ms, hladina v ‰, vstřebávání rovnoměrné.
const HOUR = 3600000;
const WINDOW = 0.75 * HOUR;
const LOSS = 0.125; // Jones (1984), doi:10.1016/0741-8329(84)90008-9
// punč (víno, rum, čaj a šťáva) nemá pevný recept, 10 % je odhad
const drinks: ReadonlyMap<string, [number, number]> = new Map([
  ['item.beer', [500, .05]], ['item.beer10', [500, .04]],
  ['item.wine', [200, .12]], ['item.mulledWine', [200, .12]], ['item.punch', [200, .10]], ['item.shot', [40, .40]],
]);
export const isAlcoholicDrink = (key: string) => drinks.has(key);
interface Dose { end: number; gain: number }
/**
 * peak a drankAt popisují jedno pití od střízlivosti po odeznění kocoviny; starší uložení je nemají.
 * detox = za tohle pití už postava na záchytné stanici byla.
 */
export interface Alcohol { at: number; level: number; doses: Dose[]; peak?: number; drankAt?: number; detox?: boolean }
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
export function readAlcohol(raw?: unknown): Alcohol {
  const s = raw as Partial<Alcohol> | null;
  if (!finite(s?.at) || !finite(s?.level)) return { at: 0, level: 0, doses: [] };
  return { at: s.at, level: s.level, doses: Array.isArray(s.doses) ? s.doses.filter(d =>
    finite(d?.end) && d.end > s.at! && d.end <= s.at! + WINDOW && finite(d.gain)) : [],
    ...(finite(s.peak) && finite(s.drankAt) && s.drankAt <= s.at ? { peak: Math.max(s.peak, s.level), drankAt: s.drankAt } : {}),
    ...(s.detox === true ? { detox: true } : {}) };
}
export function advanceAlcohol(s: Alcohol, now: number): Alcohol {
  if (now <= s.at) return s;
  // Všechny aktivní dávky už začaly; od teď přítok jen klesá, proto stačí oříznout nulu na konci.
  const levelAt = (t: number) => Math.max(0, s.doses.reduce((sum, d) => sum + d.gain * (Math.min(d.end, t) - s.at) / WINDOW,
    s.level - LOSS * (t - s.at) / HOUR));
  const next: Alcohol = { at: now, level: levelAt(now), doses: s.doses.filter(d => d.end > now) };
  // Starší uložení čas posledního nápoje nezná; převoz na záchytku ale platí i u něj, dokud postava nevystřízliví.
  if (s.drankAt === undefined) return s.detox && (next.level > 0 || next.doses.length) ? { ...next, detox: true } : next;
  // Hladina je mezi konci dávek lineární, vrchol proto leží v některém z nich; dlouhý návrat ho nepřeskočí.
  const peak = Math.max(s.peak ?? 0, s.level, next.level, ...s.doses.filter(d => d.end <= now).map(d => levelAt(d.end)));
  if (!next.level && !next.doses.length && now >= hangoverEnd(peak, s.drankAt)) return next;
  return { ...next, peak, drankAt: s.drankAt, ...(s.detox ? { detox: true } : {}) };
}
/** `share` = vypitý díl porce (doušek) */
export function drinkAlcohol(s: Alcohol, key: string, body: string, now: number, share = 1): Alcohol {
  const drink = drinks.get(key);
  if (!drink) return s;
  const next = advanceAlcohol(s, now);
  const female = ['woman', 'woman-bob', 'senior-woman'].includes(body);
  const kg = female ? 65 : body === 'man-broad' ? 95 : 80;
  const gain = drink[0] * drink[1] * .789 / (kg * (female ? .6 : .7)) * share;
  // Další sklenice před vystřízlivěním prodlužuje totéž pití, po něm začíná nové.
  const sober = !next.level && !next.doses.length;
  return { at: next.at, level: next.level, doses: [...next.doses, { end: next.at + WINDOW, gain }],
    peak: sober ? 0 : Math.max(next.peak ?? 0, next.level), drankAt: next.at, ...(next.detox && !sober ? { detox: true } : {}) };
}
export const impairment = (level: number) => level < .3 ? 0 : Math.min(1, level / 2);

/**
 * Řídit nesmí nikdo bezprostředně po požití ani po dobu vlivu alkoholu, bez hranice v promile: zákon č. 361/2000 Sb.,
 * § 5 odst. 2 písm. b), platí i pro kolo a koloběžku (§ 2 písm. d) a h), § 57 odst. 2). Na vodě § 43 odst. 2 písm. p)
 * zákona č. 114/1995 Sb.; výjimka do 0,5 ‰ se týká jen řek mimo pražskou Vltavu.
 */
export const drivingBanned = (s: Alcohol) => s.level > 0 || s.doses.length > 0;

/** Kdy hladina klesne na nulu, když postava nic dalšího nevypije (UTC v ms). */
export const soberAt = (s: Alcohol) => {
  const pending = s.doses.reduce((sum, d) => sum + d.gain * (d.end - s.at) / WINDOW, 0);
  return s.at + (s.level + pending) / LOSS * HOUR;
};

// Kocovina se rozvíjí s klesající hladinou, vrcholí kolem nuly a 16–21 h po pití už není
// (skupina J. Verstera, Utrecht; docs/POTREBY.md). Síla podle vrcholu hladiny je odhad simulace.
const HANGOVER_FROM = .8, HANGOVER_FULL = 2, HANGOVER_HOURS = 18, HANGOVER_TAIL = 6;
function hangoverEnd(peak: number, drankAt: number): number {
  // Po těžkém pití trvá odbourání déle než 18 h, příznaky doznívají ještě po něm.
  return drankAt + Math.max(HANGOVER_HOURS, peak / LOSS + HANGOVER_TAIL) * HOUR;
}
/** Síla kocoviny 0–1 v okamžiku s.at (stav předem posuň přes advanceAlcohol). */
export function hangover(s: Alcohol): number {
  if (s.drankAt === undefined || !s.peak || s.peak < HANGOVER_FROM || s.doses.length) return 0;
  const strength = Math.min(1, .3 + .7 * (s.peak - HANGOVER_FROM) / (HANGOVER_FULL - HANGOVER_FROM));
  const end = hangoverEnd(s.peak, s.drankAt);
  const fade = Math.min(1, Math.max(0, (end - s.at) / (HANGOVER_TAIL * HOUR)));
  return strength * (1 - Math.min(1, s.level / s.peak)) * fade;
}
