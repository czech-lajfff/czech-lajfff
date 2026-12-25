export type OpeningDay = Readonly<{ y: number; m: number; d: number; wd: number }>; // neděle = 0
export const DAY_SECONDS = 86_400;
const HOUR = 3600;
const DAY_MS = DAY_SECONDS * 1000;

type Span = readonly [open: number, close: number]; // hodiny; číslo nad 24 = následující ráno
type Hours = { weekday: Span; weekend?: Span | null; noHolidays?: boolean; friSat?: Span };

const OFFICE: Hours = { weekday: [8, 17], weekend: null, noHolidays: true };
/** Herní odhady, nikoli údaje o konkrétních provozovnách. Hotelové ubytování má vlastní pravidla v Lodging. */
const HOURS = {
  // Herní odhad běžné pražské posilovny/boxerského klubu: ranní a večerní provoz, kratší víkend.
  gym: { weekday: [6, 22], weekend: [8, 20] },
  boxing: { weekday: [6, 22], weekend: [8, 20] },
  shop: { weekday: [7, 22], weekend: [8, 22] }, // obecný malý obchod s občerstvením jako večerka
  mall: { weekday: [9, 21] },
  cafe: { weekday: [8, 20], weekend: [9, 20] },
  pub: { weekday: [11, 25], friSat: [11, 27] },
  restaurant: { weekday: [11, 23] },
  fast_food: { weekday: [10, 23], friSat: [10, 25] },
  church: { weekday: [10, 17], weekend: [10, 18] }, // návštěvy, nikoli bohoslužby
  museum: { weekday: [10, 18] },
  theatre: { weekday: [14, 22] },
  pharmacy: { weekday: [8, 18], weekend: [9, 13] },
  bank: OFFICE,
  office: OFFICE,
  hotel: null, // běžný přístup s klíčem 24/7, nikoli otevírací doba recepce
} satisfies Record<string, Hours | null>;
export type OpeningCategory = keyof typeof HOURS;

// https://e-sbirka.gov.cz/sb/2000/245 (§ 1 a 2); https://www.zakonyprolidi.cz/cs/2016-223#p1
const FIXED_HOLIDAYS = new Set([101, 501, 508, 705, 706, 928, 1028, 1117, 1224, 1225, 1226]);
const RETAIL_HOLIDAYS = new Set([101, 508, 928, 1028, 1225, 1226]);

/** Gregoriánský computus (US Naval Observatory, https://aa.usno.navy.mil/faq/easter), den od 1. 1. 1970. */
function easterSunday(y: number): number {
  const div = Math.trunc; // celočíselné dělení ve zdroji zahazuje zbytek
  const c = div(y / 100), n = y % 19, k = div((c - 17) / 25);
  let i = c - div(c / 4) - div((c - k) / 3) + 19 * n + 15;
  i %= 30;
  i -= div(i / 28) * (1 - div(i / 28) * div(29 / (i + 1)) * div((21 - n) / 11));
  const j = (y + div(y / 4) + i + 2 - c + div(c / 4)) % 7;
  const l = i - j, m = 3 + div((l + 40) / 44);
  return Date.UTC(y, m - 1, l + 28 - 31 * div(m / 4)) / DAY_MS;
}

type Calendar = { m: number; d: number; goodFriday: boolean; easterMonday: boolean };
function holiday(day: Calendar): boolean {
  return FIXED_HOLIDAYS.has(day.m * 100 + day.d) || day.goodFriday || day.easterMonday;
}

function calendar(day: Pick<OpeningDay, 'y' | 'm' | 'd'>, dayNo: number): Calendar {
  const easter = day.m === 3 || day.m === 4 ? easterSunday(day.y) : Infinity;
  return { m: day.m, d: day.d, goodFriday: dayNo === easter - 2, easterMonday: dayNo === easter + 1 };
}

export function isCzechHoliday(day: Pick<OpeningDay, 'y' | 'm' | 'd'>): boolean {
  return holiday(calendar(day, Date.UTC(day.y, day.m - 1, day.d) / DAY_MS));
}

/** Od které hodiny je ten den zakázaný prodej ve velkých prodejnách (§ 1 zákona č. 223/2016 Sb.), jinak null. */
export function retailBanFrom(day: Pick<OpeningDay, 'y' | 'm' | 'd'>): 0 | 12 | null {
  const md = day.m * 100 + day.d;
  if (md === 1224) return 12;
  return RETAIL_HOLIDAYS.has(md) || calendar(day, Date.UTC(day.y, day.m - 1, day.d) / DAY_MS).easterMonday ? 0 : null;
}

type ClosedReason = 'retailHoliday' | 'publicHoliday' | 'dayOff' | 'outsideHours';
export type OpeningStatus =
  | { open: true; closesAt: number | null }
  | { open: false; reason: ClosedReason; /** null = v dohledné době neotevře */ nextOpen: number | null };

/** Sekundy v pražském občanském kalendáři, nikoli časová známka UTC. Nepoužíváme GameTime.abs ani zónu klienta. */
export function openingStatus(type: string, day: OpeningDay, seconds: number, salesAreaM2?: number): OpeningStatus {
  // Nové typy interiérů s vlastním režimem nedostanou omylem obecnou otevírací dobu.
  const hours: Hours | null = Object.hasOwn(HOURS, type) ? HOURS[type as OpeningCategory] : null;
  if (!hours) return { open: true, closesAt: null };
  const dayNo = Date.UTC(day.y, day.m - 1, day.d) / DAY_MS;
  const today = dayNo * DAY_SECONDS;
  // Bez doložené prodejní plochy používáme herní archetyp: samostatná večerka vs. velkoprodejna.
  // Půdorys domu ani ze seedu odvozené rozměry místnosti nedokládají velikost reálné prodejny.
  const restrictedRetail = (type === 'shop' || type === 'mall') &&
    (salesAreaM2 === undefined ? type === 'mall' : salesAreaM2 > 200);

  const span = (offset: number): Span | ClosedReason => {
    const n = dayNo + offset;
    const date = offset === 0 ? null : new Date(n * DAY_MS);
    const wd = date ? date.getUTCDay() : day.wd;
    const c = calendar(date ? { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() } : day, n);
    const md = c.m * 100 + c.d;
    if (restrictedRetail && (RETAIL_HOLIDAYS.has(md) || c.easterMonday)) return 'retailHoliday';
    if (hours.noHolidays && holiday(c)) return 'publicHoliday';
    const regular = (wd === 5 || wd === 6) && hours.friSat ? hours.friSat
      : (wd === 0 || wd === 6) && hours.weekend !== undefined ? hours.weekend : hours.weekday;
    if (!regular) return 'dayOff';
    return restrictedRetail && md === 1224 ? [regular[0], Math.min(12, regular[1])] : regular;
  };

  if (hours.weekday[1] > 24 || (hours.friSat?.[1] ?? 0) > 24) {
    const yesterday = span(-1);
    if (typeof yesterday !== 'string' && seconds < (yesterday[1] - 24) * HOUR) {
      return { open: true, closesAt: today + (yesterday[1] - 24) * HOUR };
    }
  }

  const current = span(0);
  let reason: ClosedReason;
  if (typeof current === 'string') reason = current;
  else {
    const [open, close] = current;
    if (seconds < open * HOUR) return { open: false, reason: 'outsideHours', nextOpen: today + open * HOUR };
    if (seconds < close * HOUR) return { open: true, closesAt: today + close * HOUR };
    reason = restrictedRetail && day.m === 12 && day.d === 24 ? 'retailHoliday' : 'outsideHours';
  }
  for (let offset = 1; ; offset++) { // každý odhadovaný rozpis má otevírací den alespoň jednou týdně mimo svátky
    const next = span(offset);
    if (typeof next !== 'string') return { open: false, reason, nextOpen: today + offset * DAY_SECONDS + next[0] * HOUR };
  }
}
