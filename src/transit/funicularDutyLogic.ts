/** Provozní kalendář a bodování obsluhy petřínské lanovky; bez Three.js a DOM. */
export const FUNICULAR_OPEN = 7 * 3600;
export const FUNICULAR_CLOSE = 22 * 3600 + 15 * 60;
export const FUNICULAR_DAY_HEADWAY = 10 * 60;
export const FUNICULAR_SHOULDER_HEADWAY = 15 * 60;
export const FUNICULAR_MAX_SPEED = 4;
export const FUNICULAR_RIDE_SECONDS = 3.2 * 60;
export const FUNICULAR_ROUTE_METRES = 509;
const FUNICULAR_CAPACITY = 120;

export type FunicularClosure = 'reconstruction' | 'filming' | 'maintenance' | 'hours';
export interface FunicularService {
  running: boolean;
  hours: readonly [number, number] | null;
  closure?: FunicularClosure;
}

const dayStamp = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
const dateIs = (d: Date, m: number, day: number) => d.getMonth() === m - 1 && d.getDate() === day;

/** Provoz nových vozů začal 22. 9. 2026; DPP předtím uvádí přerušení od 13. 9. 2024. */
export function funicularServiceHours(date: Date): readonly [number, number] | null {
  const reopen = Date.UTC(2026, 8, 22);
  if (dayStamp(date) < reopen) return null;
  if (date.getFullYear() === 2026 && date.getMonth() === 10 && date.getDate() >= 10 && date.getDate() <= 13) return null;
  if (date.getFullYear() === 2027 && date.getMonth() === 2 && date.getDate() >= 8 && date.getDate() <= 25) return null;
  let end = FUNICULAR_CLOSE;
  if (date.getFullYear() === 2026 && dateIs(date, 12, 24)) end = 16 * 3600;
  if (date.getFullYear() === 2026 && dateIs(date, 12, 31)) end = 18 * 3600;
  return [FUNICULAR_OPEN, end];
}

export function funicularService(date: Date, seconds: number): FunicularService {
  const hours = funicularServiceHours(date);
  if (!hours) {
    const closure: FunicularClosure = date.getFullYear() === 2026 && date.getMonth() === 10 && date.getDate() >= 10 && date.getDate() <= 13
      ? 'filming' : date.getFullYear() === 2027 && date.getMonth() === 2 && date.getDate() >= 8 && date.getDate() <= 25
        ? 'maintenance' : 'reconstruction';
    return { running: false, hours: null, closure };
  }
  return { running: seconds >= hours[0] && seconds < hours[1], hours,
    ...seconds >= hours[0] && seconds < hours[1] ? {} : { closure: 'hours' as const } };
}

/** 15 minut na okrajích dne, přesně podle provozního oznámení DPP. */
export function funicularHeadway(seconds: number): number {
  return seconds < 9 * 3600 || seconds >= 20 * 3600
    ? FUNICULAR_SHOULDER_HEADWAY : FUNICULAR_DAY_HEADWAY;
}

/** Nejbližší odjezd v dnešním intervalu; null znamená konec provozu nebo den mimo provoz. */
export function nextFunicularDeparture(date: Date, seconds: number): number | null {
  const hours = funicularServiceHours(date);
  if (!hours) return null;
  const [start, end] = hours;
  for (let departure = start; departure <= end;) {
    if (departure >= seconds) return departure;
    departure += funicularHeadway(departure);
  }
  return null;
}

/** 100 bodů při odjezdu v plánovaném slotu; nula odchylkou 120 s. */
export function funicularIntervalScore(actual: number, planned: number): number {
  if (!Number.isFinite(actual) || !Number.isFinite(planned)) return 0;
  return Math.max(0, Math.round(100 * (1 - Math.abs(actual - planned) / 120)));
}

/** Odchylka vozu od značky: přesnost do 2 m plná, při 8 m poloviční. */
export function funicularStopScore(offset: number): number {
  const d = Math.abs(offset);
  if (!Number.isFinite(d)) return 0;
  if (d <= 2) return 100;
  if (d >= 8) return 50;
  return Math.round(100 - (d - 2) * (50 / 6));
}

/** Hladký start a dojezd bez nouzového brzdění; každá prudká událost ubere 20 bodů. */
export function funicularSmoothnessScore(roughEvents: number): number {
  return Math.max(0, 100 - Math.max(0, Math.floor(roughEvents)) * 20);
}

/** Pozice druhé koleje ve výhybně: plný odstup uprostřed, plynulý náběh po 24 m. */
export function funicularPassingOffset(s: number, length: number, lane: 0 | 1): number {
  if (lane === 0 || !Number.isFinite(s) || !Number.isFinite(length) || length <= 0) return 0;
  const half = length / 2;
  const ramp = 24;
  const flat = 52;
  const d = Math.abs(s - half);
  let blend: number;
  if (d <= flat / 2) blend = 1;
  else if (d >= flat / 2 + ramp) blend = 0;
  else {
    const u = (flat / 2 + ramp - d) / ramp;
    blend = u * u * (3 - 2 * u);
  }
  return 3.6 * blend;
}

/** Deterministická obsazenost: model poptávky, nikoli živý údaj o počtu cestujících DPP. */
export function funicularPassengerExchange(aboard: number, terminal: boolean, seed: number): { aboard: number; alighted: number; boarded: number } {
  const count = Math.max(0, Math.min(FUNICULAR_CAPACITY, Math.floor(aboard)));
  let x = seed | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  const random = ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  const alighted = terminal ? count : Math.min(count, Math.round(count * (0.25 + random * 0.35)));
  const boarded = Math.round((terminal ? 24 : 5) + random * (terminal ? 36 : 11));
  const next = Math.min(FUNICULAR_CAPACITY, count - alighted + boarded);
  return { aboard: next, alighted, boarded: next - (count - alighted) };
}

/** temeno kolejnice nad terénem (m) */
export const FUNICULAR_RAIL = 0.14;

/** Vůz na koleji: sklon podle konců vozu a výška tak, aby kolej nikde pod vozem nebyla nad jeho rovinou. `ground(d)` = povrch `d` m z kopce od středu. */
export function funicularSeat(ground: (d: number) => number): { y: number; pitch: number } {
  const low = ground(6), high = ground(-6), slope = (high - low) / 12;
  let y = (low + high) / 2;
  for (const d of [-3, 0, 3]) y = Math.max(y, ground(d) + slope * d);
  return { y: y + FUNICULAR_RAIL, pitch: Math.atan(slope) };
}

/** Jak daleko od konce trati v datech stojí střed vozu ve stanici (m), podle půdorysů hal v OSM. */
export const FUNICULAR_DOCK: Record<string, number> = { Újezd: 3.9, Petřín: 16.2 };

/** Střed vozu, jehož čelo je `front` m od začátku trati dlouhé `length`. V konečných stojí v bodě `dock` a `end` m před koncem trati; na prvních a posledních 60 m se rozdíl proti ostatní trati plynule ztratí. */
export function funicularCentre(front: number, length: number, dock: number, end: number): number {
  const centre = front - 6, free = 60, from = length - free;
  if (centre < free) return dock + Math.max(0, front) * (free - dock) / (free + 6);
  return centre < from ? centre : from + Math.min(1, (centre - from) / (free - 6)) * (free - end);
}

/** Čelo vozu pro `funicularCentre` ve směně, která počítá se středem vozu `centre` m od začátku trati, nejméně `half`. Ve výchozí stanici je čelo 0 jako v běžném provozu, od 60 m jede 6 m před středem. */
export function funicularDutyFront(centre: number, half: number): number {
  return centre < 60 ? Math.max(0, centre - half) * 66 / (60 - half) : centre + 6;
}

/**
 * Stanoviště řidiče v kabině. Model má +z vždy z kopce (`meshYaw` je natočení vozu),
 * proto nahoru stojí v horním oddílu a dívá se proti natočení vozu.
 */
export function funicularCabView(direction: 'up' | 'down', meshYaw: number): { yaw: number; bay: 0 | 3; z: number; floor: number } {
  const up = direction === 'up';
  return up
    ? { yaw: meshYaw + Math.PI, bay: 3, z: -3.8, floor: 0.46 + 3 * 0.78 }
    : { yaw: meshYaw, bay: 0, z: 3.8, floor: 0.46 };
}

/** Po skončení směny je `previous` prázdné, takže další nástup ve stejném směru pohled znovu srovná. */
export function funicularCabFace(previous: string | null, direction: 'up' | 'down', bay: 0 | 3): { face: string; snap: boolean } {
  const face = `${direction}:${bay}`;
  return { face, snap: previous !== face };
}
