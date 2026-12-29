import { ROYAL_ROUTE } from './crowdPlaces';
import { VISITOR_ORIGINS, VISITOR_SHARE_TOTAL, type ChatLanguage, type VisitorOrigin } from '../data/visitorOrigins';

/** A seed is passed in and returned: the caller controls reproducibility and owns its random stream. */
export interface RandomResult<T> { value: T; seed: number }
function chatRandom(seed: number): RandomResult<number> {
  let s = seed >>> 0;
  if (s === 0) s = 0x6d2b79f5;
  s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
  return { value: (s >>> 0) / 0x100000000, seed: s >>> 0 };
}
export function chooseVisitorOrigin(seed: number): RandomResult<VisitorOrigin> {
  const random = chatRandom(seed);
  let n = random.value * VISITOR_SHARE_TOTAL;
  for (const origin of VISITOR_ORIGINS) {
    n -= origin.share;
    if (n < 0) return { value: origin, seed: random.seed };
  }
  return { value: VISITOR_ORIGINS[VISITOR_ORIGINS.length - 1], seed: random.seed };
}

export type ChatPlaceKind = 'street' | 'hotel' | 'castle' | 'bridge' | 'residential' | 'park' | 'transit';
export interface ChatPlace { kind: ChatPlaceKind; streetName?: string; historicCore?: boolean }
/** Qualitative game-design weights, not estimates of residents on individual streets. Month is 1–12. */
const SEASON = [0.65, 0.65, 0.78, 0.88, 0.96, 1, 1.15, 1.15, 0.98, 0.9, 0.8, 1.1] as const;
export function touristProbability(place: ChatPlace, month: number): number {
  const touristPlace = place.kind === 'hotel' || place.kind === 'castle' || place.kind === 'bridge' ||
    (place.historicCore === true && place.streetName !== undefined && ROYAL_ROUTE.includes(place.streetName));
  const base = touristPlace ? 0.82 : place.kind === 'residential' ? 0.025 : 0.15;
  const m = Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1;
  return Math.min(touristPlace ? 0.95 : 0.49, base * SEASON[m - 1]);
}
export interface ChatGroup { origin: VisitorOrigin['id'] | 'local'; language: ChatLanguage; topic: ChatTopic; turn: number; members: number }
/** `weather`: silný déšť nebo sněžení, slabší srážky 'other', jinak 'clear'; `temp` ve °C */
export interface ChatContext { place: ChatPlace; month: number; day?: number; hour: number; temp: number; weather: 'clear' | 'rain' | 'snow' | 'other' }
/** srážky (0–1), od kterých se o nich mluví, a slabé, při kterých ještě neplatí hlášky o vedru */
const WET = 0.3, DRIZZLE = 0.05;
export function chatWeather(rain: number, snow: number): ChatContext['weather'] {
  return snow >= WET ? 'snow' : rain >= WET ? 'rain' : Math.max(rain, snow) >= DRIZZLE ? 'other' : 'clear';
}
/** o vedru a stínu se mluví od této teploty (°C), o zimě a rukavicích do této */
export const HEAT_TEMP = 26, COLD_TEMP = 5;
export type ChatTopic = 'sights' | 'hotel' | 'commute' | 'neighbourhood' | 'park' | 'weather' | 'winter' | 'summer' | 'morning' | 'evening' | 'advent';
export function chatTopics(ctx: ChatContext): ChatTopic[] {
  const topics: ChatTopic[] = [];
  if (ctx.place.kind === 'hotel') topics.push('hotel');
  if (ctx.place.kind === 'castle' || ctx.place.kind === 'bridge' || (ctx.place.historicCore === true && ctx.place.streetName !== undefined && ROYAL_ROUTE.includes(ctx.place.streetName))) topics.push('sights');
  if (ctx.place.kind === 'transit') topics.push('commute');
  if (ctx.place.kind === 'residential') topics.push('neighbourhood');
  if (ctx.place.kind === 'park') topics.push('park');
  if (ctx.weather === 'rain' || ctx.weather === 'snow') topics.push('weather');
  // o vedru a zimě rozhoduje skutečná teplota, ne měsíc; stín se hledá jen ve dne a bez deště
  if (ctx.temp <= COLD_TEMP) topics.push('winter');
  if (ctx.temp >= HEAT_TEMP && ctx.weather === 'clear' && ctx.hour >= 9 && ctx.hour < 20) topics.push('summer');
  if (ctx.month === 12 && ctx.day !== undefined && ctx.day <= 24) topics.push('advent');
  if (ctx.hour >= 5 && ctx.hour < 11) topics.push('morning');
  if (ctx.hour >= 18 || ctx.hour < 5) topics.push('evening');
  if (topics.length === 0) topics.push('neighbourhood');
  return topics;
}
export function createChatGroup(ctx: ChatContext, members: number, seed: number): RandomResult<ChatGroup> {
  const category = chatRandom(seed);
  const tourist = category.value < touristProbability(ctx.place, ctx.month);
  const chosen = tourist ? chooseVisitorOrigin(category.seed) : null;
  const random = chatRandom(chosen?.seed ?? category.seed);
  const topics = chatTopics(ctx);
  return { seed: random.seed, value: { origin: chosen?.value.id ?? 'local', language: chosen?.value.language ?? 'cs',
    topic: topics[Math.floor(random.value * topics.length)], turn: 0, members: Math.max(2, Number.isFinite(members) ? Math.floor(members) : 2) } };
}
/** An exchange advances the speaker without changing the group's language or topic. */
export function advanceChat(group: ChatGroup): { speaker: number; group: ChatGroup } {
  return { speaker: group.turn % group.members, group: { ...group, turn: group.turn + 1 } };
}

export interface UsedExchange { id: string; at: number; x: number; z: number }
const CHAT_MEMORY_SECONDS = 600;
const CHAT_MEMORY_RADIUS = 150;
/** The caller shares this immutable memory between groups around the player. Null means no eligible exchange. */
export function chooseExchange(ids: readonly string[], memory: readonly UsedExchange[], position: { x: number; z: number }, now: number, seed: number): RandomResult<{ id: string | null; memory: UsedExchange[] }> {
  const retained = memory.filter(item => now - item.at < CHAT_MEMORY_SECONDS);
  const eligible = ids.filter(id => retained.some(item => item.id === id && Math.hypot(item.x - position.x, item.z - position.z) <= CHAT_MEMORY_RADIUS) === false);
  if (eligible.length === 0) return { seed, value: { id: null, memory: retained } };
  const random = chatRandom(seed), id = eligible[Math.floor(random.value * eligible.length)];
  return { seed: random.seed, value: { id, memory: [...retained, { id, at: now, x: position.x, z: position.z }] } };
}

export interface CaptionBox { left: number; right: number; top: number; bottom: number }
export type CaptionSide = 'left' | 'right';
/** Strana titulku vůči mluvčímu; null, když stojí nad ním a není celý vlevo ani vpravo. */
export function captionSideOf(placed: CaptionBox, speaker: CaptionBox): CaptionSide | null {
  if (placed.right <= speaker.left) return 'left';
  if (placed.left >= speaker.right) return 'right';
  return null;
}
/**
 * Místo pro titulek mimo panely, mluvčího i hráče: kde je, jinak vedle mluvčího, jinak vedle hráče,
 * jinak pod panelem, jinak vedle panelu. Vrací posun levého horního rohu, nebo null, když se celý
 * titulek nikam nevejde. `prefer` drží stranu z minulého snímku, dokud je volná.
 */
export function captionPlace(box: CaptionBox, panels: readonly CaptionBox[], view: { width: number; height: number }, gap = 6, speaker?: CaptionBox | null, player?: CaptionBox | null, prefer?: CaptionSide | null): { dx: number; dy: number } | null {
  const width = box.right - box.left, height = box.bottom - box.top;
  const occupied = [...panels, ...[speaker, player].filter((b): b is CaptionBox => !!b)];
  const free = (left: number, top: number) => left >= 0 && top >= 0 && left + width <= view.width && top + height <= view.height &&
    occupied.every((p) => left + width <= p.left || p.right <= left || top + height <= p.top || p.bottom <= top);
  const inside = (value: number, size: number) => Math.min(Math.max(value, gap), size - gap);
  const x = inside(box.left, view.width - width), y = inside(box.top, view.height - height);
  const besideSide = (body: CaptionBox, side: CaptionSide): [number, number][] => {
    // vedle postavy ve výšce hlavy: titulek nesmí spadnout na obličej, když uhne panelu dolů
    const head = Math.min(y, body.top - height);
    const left = side === 'left' ? body.left - gap - width : body.right + gap;
    return [[left, head], [left, y]];
  };
  if (prefer && speaker) {
    const held = besideSide(speaker, prefer).find(([left, top]) => free(left, top));
    if (held) return { dx: held[0] - box.left, dy: held[1] - box.top };
  }
  if (free(x, y)) return { dx: x - box.left, dy: y - box.top };
  const spots: [number, number][] = [];
  const beside = (body: CaptionBox) => {
    spots.push(...besideSide(body, 'right'), ...besideSide(body, 'left'));
  };
  if (speaker) beside(speaker);
  if (player) beside(player);
  const hits = panels.filter((p) => x < p.right && p.left < x + width && y < p.bottom && p.top < y + height);
  spots.push(...hits.map((p) => [x, p.bottom + gap] as [number, number]), ...hits.flatMap((p) => [[p.right + gap, y], [p.left - gap - width, y]] as [number, number][]));
  const found = spots.find(([left, top]) => free(left, top));
  return found ? { dx: found[0] - box.left, dy: found[1] - box.top } : null;
}
