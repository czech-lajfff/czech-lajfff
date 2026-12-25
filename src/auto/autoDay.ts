// Samostatný život postavy (#259): jediná rozhodovací logika pro dopočet za nepřítomnost i sledování naživo.
// Plánuje vždy jeden blok podle potřeb, směny, otevíracích dob, spojů a počasí; čas, peníze a energii účtuje autoLife.ts.
// Pravidla a meze popisuje docs/AUTO.md.
import { pragueClock } from '../core/GameTime';
import { hash01 } from '../core/util';
import { TICKETS } from '../activities/Economy';
import { FOOD_PRICES, type Dish } from '../activities/foodPrices';
import { canEnterApartment, GUEST_HOUSE_BREAKFAST, quote, receptionOpen, stayActive, type SavedStay, type Stars } from '../activities/lodgingLogic';
import { openingStatus } from '../activities/openingHours';
import type { PlannedShift } from '../activities/workPlan';
import type { Effort } from '../player/energy';
import { advanceAutoLife, interruptAutoLife, type AutoCheckpoint, type AutoKind, type AutoOpportunity } from './autoLife';
import { pragueInstant, roomCheckoutMs } from './autoClock';
import { rideSpan, tripSpot, type Spot, type Trip } from './autoTravel';

const MIN = 60_000, HOUR = 60 * MIN;

export const NATURES = ['worker', 'tourist', 'athlete', 'relaxed'] as const;
export type Nature = typeof NATURES[number];
export interface AutoPrefs {
  nature: Nature;
  /** denní rozpočet na jídlo a jízdenky v haléřích */ dailyCents: number;
  /** prodlužovat zaplacený nocleh o další noc */ renew: boolean;
}
export const DAILY_BUDGETS = [30_000, 60_000, 100_000] as const;
export const DEFAULT_PREFS: AutoPrefs = { nature: 'relaxed', dailyCents: 60_000, renew: false };
/** Pod tento zůstatek postava za nic neutratí. */
export const RESERVE_CENTS = 20_000;

export type FoodKind = 'cafe' | 'restaurant' | 'pub' | 'fast_food';
export type FoodPlaces = Record<FoodKind, readonly (readonly [id: number, x: number, z: number])[]>;
export interface Sight extends Spot { id: string }

/** Fakta o světě připnutá na celý výpočet. Všechny funkce jsou čisté, stejný vstup dá stejný výsledek. */
export interface AutoFacts {
  /** vlastní nebo pronajatý byt; untilMs = konec, když na nájem nejsou peníze */ flat?: Spot & { untilMs?: number };
  shifts(nowMs: number): readonly PlannedShift[];
  food: FoodPlaces | null;
  sights: readonly Sight[];
  trip(from: Spot, to: Spot, startMs: number, opts: { ride: boolean; wet?: boolean }): Trip | null;
  wet(ms: number): boolean;
  /** pod tento zůstatek postava nic neutratí (nezbytná rezerva a blížící se nájem) */ reserveCents: number;
  /** smí postava nastoupit do práce (energie, alkohol)? */ fit(energy: number, ms: number): boolean;
}

/** Co si samostatný život pamatuje mezi bloky; peníze a energie drží checkpoint. */
export interface AutoDayState extends Spot {
  /** 'home', 'work', 'food:<druh>:<id>', 'sight:<id>' nebo '' */ at: string;
  /** pražský den, pro který platí počítadla níže */ day: number;
  /** snědená jídla: 1 snídaně, 2 oběd, 4 večeře */ meals: number;
  visits: number;
  ran: boolean;
  /** poslední navštívená místa, ať se výlety střídají */ visited: string[];
  ticketUntilMs: number;
  /** nastoupená směna: po převzetí řízení ji jde dokončit */ shift?: string;
  /** zmeškaná směna, znovu se o ni postava nepokouší */ missed?: string;
  stay?: SavedStay;
  /** spánek, do kterého postavu uložil člověk před odchodem */ bed?: { fromMs: number; toMs: number };
}
export const newAutoDay = (pos: Spot, extra: Partial<AutoDayState> = {}): AutoDayState =>
  ({ x: pos.x, z: pos.z, at: '', day: -1, meals: 0, visits: 0, ran: false, visited: [], ticketUntilMs: 0, ...extra });

export type AutoWhat = 'sleep' | 'nap' | 'work' | 'meal' | 'breakfast' | 'trip' | 'visit' | 'run' | 'rest' | 'lodging';
export interface AutoPlan {
  what: AutoWhat;
  /** kde činnost probíhá, u cesty cíl (stejné kódy jako AutoDayState.at) */ place: string;
  from: Spot; to: Spot;
  opportunity: AutoOpportunity;
  trip?: Trip;
  dish?: Dish;
  shift?: string;
  /** směna, kterou postava při tomhle rozhodnutí vzdala */ missed?: string;
  /** platnost jízdenky koupené na tuto cestu */ ticketUntilMs?: number;
}

export interface AutoEntry {
  what: AutoWhat; place: string;
  fromMs: number; toMs: number;
  complete: boolean; interrupted: boolean;
  meters?: number; moneyCents?: number; dish?: Dish;
  /** linky a krajní zastávky cesty MHD */ lines?: string[]; stops?: [string, string];
}

const KIND: Record<AutoWhat, { kind: AutoKind; effort: Effort }> = {
  sleep: { kind: 'sleep', effort: 'sleep' }, nap: { kind: 'sleep', effort: 'nap' }, work: { kind: 'work', effort: 'awake' },
  meal: { kind: 'meal', effort: 'awake' }, breakfast: { kind: 'meal', effort: 'awake' }, trip: { kind: 'walk', effort: 'walk' },
  visit: { kind: 'leisure', effort: 'awake' }, run: { kind: 'leisure', effort: 'run' }, rest: { kind: 'wait', effort: 'awake' },
  lodging: { kind: 'leisure', effort: 'awake' },
};

const NATURE: Record<Nature, { visits: number; reach: number; visitMin: number; run: boolean }> = {
  worker: { visits: 1, reach: 2500, visitMin: 30, run: false },
  tourist: { visits: 4, reach: 6000, visitMin: 45, run: false },
  athlete: { visits: 1, reach: 3500, visitMin: 30, run: true },
  relaxed: { visits: 1, reach: 2500, visitMin: 60, run: false },
};
/** Okna jídel v hodinách a jejich délka v minutách; časy jsou návyk postavy, ne tvrzení o všech lidech. */
const MEALS = [
  { bit: 1, from: 6.5, to: 10, minutes: 25, kinds: ['cafe'] },
  { bit: 2, from: 11.5, to: 15.5, minutes: 40, kinds: ['restaurant', 'pub', 'fast_food'] },
  { bit: 4, from: 17.5, to: 20.5, minutes: 45, kinds: ['restaurant', 'pub', 'fast_food'] },
] as const satisfies readonly { bit: number; from: number; to: number; minutes: number; kinds: readonly FoodKind[] }[];
const DISHES: Record<FoodKind, readonly Dish[]> = {
  cafe: ['item.vetrnik'], restaurant: ['item.svickova', 'item.friedCheese'], pub: ['item.utopenec'], fast_food: ['item.sausage', 'item.cheeseBun'],
};
const FOOD_REACH = 1500, MEAL_ENERGY = 5;
const SLEEP_MS = 8 * HOUR, WAKE = 7, MORNING_MS = 45 * MIN;
/** Rezerva na cestu do práce, spoj může jet o chvíli později než v odhadu. */
const WORK_MARGIN_MS = 15 * MIN;
/** Kdo přijel do práce dřív, na začátek směny tam už počká. */
const AT_WORK_EARLY_MS = HOUR;
const RUN_MS = 35 * MIN, RUN_METERS = 5400;
const VISIT_FROM = 9, VISIT_TO = 20;
const DROWSY = 20;

const near = (a: Spot, b: Spot, d = 5) => Math.hypot(a.x - b.x, a.z - b.z) < d;
const textHash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };

interface Home extends Spot { untilMs: number; stay?: SavedStay }
export function autoHome(d: AutoDayState, f: Pick<AutoFacts, 'flat'>, ms: number): Home | null {
  if (f.flat && ms < (f.flat.untilMs ?? Infinity)) return { x: f.flat.x, z: f.flat.z, untilMs: f.flat.untilMs ?? Infinity };
  const s = d.stay;
  if (!s?.paid || !s.kind || s.kind === 'camp_site' || !s.entrance) return null;
  const { day, seconds } = pragueClock(ms);
  if (!stayActive(s, day, seconds) || (s.kind === 'apartment' && !canEnterApartment(s, day, seconds))) return null;
  return { ...s.entrance, untilMs: roomCheckoutMs(s), stay: s };
}

function venueOpen(kind: FoodKind, ms: number, durationMs: number): boolean {
  for (const at of [ms, ms + durationMs - 1000]) {
    const { day, seconds } = pragueClock(at), date = new Date(day * 86_400_000);
    const status = openingStatus(kind, { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate(), wd: date.getUTCDay() }, seconds);
    if (!status.open) return false;
  }
  return true;
}

/** Vybere další blok. Volá se jen na hranici bloků, checkpoint nemá nic rozpracovaného. */
export function planAuto(cp: AutoCheckpoint, d: AutoDayState, f: AutoFacts, prefs: AutoPrefs): AutoPlan {
  const now = cp.atMs, { day, seconds } = pragueClock(now), wet = f.wet(now), nature = NATURE[prefs.nature];
  const home = autoHome(d, f, now), atHome = !!home && d.at === 'home' && near(d, home);
  const affordable = (cents: number) => cents <= prefs.dailyCents - cp.spentCents && cp.moneyCents - cents >= f.reserveCents;
  const hour = (h: number, on = day) => pragueInstant(on, Math.round(h * 3600));

  const block = (what: AutoWhat, durationMs: number, extra: Partial<AutoPlan> & { costCents?: number; incomeCents?: number; energyDelta?: number; meters?: number; effort?: Effort; id?: string } = {}): AutoPlan => {
    const { costCents, incomeCents, energyDelta, meters, effort, id, ...plan } = extra;
    const ms = Math.max(1000, Math.round(durationMs / 1000) * 1000);
    return {
      what, place: d.at, from: { x: d.x, z: d.z }, to: { x: d.x, z: d.z }, ...plan,
      opportunity: {
        id: id ?? `${what}:${now}`, ...KIND[what], ...(effort ? { effort } : {}), availableFromMs: now, availableUntilMs: now + ms, durationMs: ms, priority: 0,
        ...(costCents ? { costCents } : {}), ...(incomeCents ? { incomeCents } : {}), ...(energyDelta ? { energyDelta } : {}), ...(meters ? { distanceMeters: meters } : {}),
      },
    };
  };

  /** cesta s cenou jízdenky; bez peněz na jízdenku jen pěšky */
  const travel = (to: Spot, from: Spot = d, at = now): { trip: Trip; cost: number; until?: number } | null => {
    const paid = d.ticketUntilMs > at;
    const trip = f.trip(from, to, at, { ride: paid || affordable(TICKETS[1].price * 100), wet: f.wet(at) });
    const span = trip && rideSpan(trip);
    if (!trip || !span || d.ticketUntilMs >= at + span.toMs) return trip && { trip, cost: 0 };
    const ticket = TICKETS.find((t) => t.minutes * MIN >= span.toMs - span.fromMs);
    if (ticket && affordable(ticket.price * 100)) return { trip, cost: ticket.price * 100, until: at + span.fromMs + ticket.minutes * MIN };
    const foot = f.trip(from, to, at, { ride: false });
    return foot && { trip: foot, cost: 0 };
  };
  const go = (to: Spot, place: string, way = travel(to)): AutoPlan | null => {
    if (!way) return null;
    const { trip, cost, until } = way;
    // energie za chůzi k zastávce: blok se účtuje jako bdění, chůze stojí navíc 3,75 % za hodinu
    const walkMs = trip.rides ? trip.legs.reduce((n, l) => n + (l.mode === 'walk' ? l.ms : 0), 0) : 0;
    return block('trip', trip.ms, { place, to: { x: to.x, z: to.z }, trip, meters: trip.meters, costCents: cost, ticketUntilMs: until,
      ...(trip.rides ? { effort: 'awake', energyDelta: -3.75 * walkMs / HOUR } : {}) });
  };
  const way = (to: Spot, from: Spot = d, at = now) => near(from, to) ? 0 : travel(to, from, at)?.trip.ms;
  const rest = (untilMs: number) => block('rest', Math.max(5 * MIN, Math.min(2 * HOUR, untilMs - now)));

  // --- směna: rozběhnutou jde jen dokončit, na novou musí postava přijít včas ---
  const shift = f.shifts(now).find((s) => s.toMs > now && s.id !== d.missed && (s.fromMs >= now || s.id === d.shift));
  let leaveMs = Infinity;
  if (shift) {
    const atWork = near(d, shift.place), late = shift.fromMs < now;
    const wayMs = atWork ? 0 : way(shift.place, d, Math.max(now, shift.fromMs - HOUR)) ?? Infinity;
    leaveMs = late ? now : shift.fromMs - (atWork ? AT_WORK_EARLY_MS : wayMs + WORK_MARGIN_MS);
    if (now >= leaveMs) {
      if (atWork) {
        if (now < shift.fromMs) return block('rest', shift.fromMs - now, { place: 'work' });
        if (f.fit(cp.energy.level, now)) {
          const ms = shift.toMs - now;
          return block('work', ms, { id: `shift:${shift.id}:${now}`, place: 'work', shift: shift.id, effort: shift.effort,
            incomeCents: Math.round(shift.payCents * ms / (shift.toMs - shift.fromMs)) });
        }
      } else {
        const plan = go(shift.place, 'work');
        if (plan && (late ? now + plan.opportunity.durationMs < shift.toMs : now + plan.opportunity.durationMs <= shift.fromMs)) return plan;
      }
      // nestihne to nebo nesmí nastoupit: směna propadá, plán pokračuje bez ní
      return { ...planAuto(cp, { ...d, missed: shift.id }, f, prefs), missed: shift.id };
    }
  }

  // --- spánek: osm hodin před ranním vstáváním ---
  const morning = seconds < 12 * 3600 ? day : day + 1;
  let wakeMs = hour(WAKE, morning);
  if (shift && shift.fromMs < hour(12, morning) && shift.fromMs > hour(0, morning)) {
    const commute = home ? way(shift.place, home, shift.fromMs - HOUR) ?? HOUR : Math.max(0, shift.fromMs - leaveMs - WORK_MARGIN_MS);
    wakeMs = Math.min(wakeMs, shift.fromMs - commute - WORK_MARGIN_MS - MORNING_MS);
  }
  // kdo je k večeru vyčerpaný, jde si lehnout až o dvě hodiny dřív a spí v kuse
  const bedMs = wakeMs - SLEEP_MS - (cp.energy.level < DROWSY ? 2 * HOUR : 0), night = now >= bedMs && now < wakeMs - 15 * MIN;
  if (d.bed && atHome && now < Math.min(d.bed.toMs, leaveMs)) {
    if (now < d.bed.fromMs) return rest(d.bed.fromMs);
    return block('sleep', Math.min(d.bed.toMs, leaveMs, home.untilMs) - now);
  }
  if (night || cp.energy.level < DROWSY) {
    if (home && !atHome) {
      const plan = go(home, 'home');
      if (plan && now + plan.opportunity.durationMs < home.untilMs) return plan;
    }
    const untilMs = Math.min(night ? wakeMs : now + 2 * HOUR, leaveMs, atHome ? home.untilMs : Infinity);
    if (untilMs - now >= 5 * MIN) return block(atHome ? 'sleep' : 'nap', untilMs - now);
  }
  /** kdy nejpozději musí být postava volná: odchod do práce nebo postel */
  const freeMs = Math.min(leaveMs, now < bedMs ? bedMs : Infinity);
  const back = (from: Spot, at: number) => freeMs === leaveMs && shift ? way(shift.place, from, at) ?? Infinity : home ? way(home, from, at) ?? Infinity : 0;

  // --- nocleh: večer předtím, než pobyt skončí, zaplatí další noc ---
  if (prefs.renew && atHome && home.stay && !f.flat && pragueClock(home.untilMs).day === day + 1
    && seconds >= 18 * 3600 && receptionOpen(seconds, home.stay.kind)) {
    const s = home.stay, q = quote({ id: s.id, kind: s.kind!, ...(s.hotelStars ? { stars: s.hotelStars as Stars } : {}) }, day + 1, 1);
    // nocleh má vlastní souhlas, do denního rozpočtu na jídlo a jízdné se nepočítá
    if (q.available && cp.moneyCents - q.total * 100 >= f.reserveCents) return block('lodging', 10 * MIN, { id: `lodging:${s.id}:${day}`, costCents: q.total * 100 });
  }

  // --- jídlo ---
  for (const m of MEALS) {
    if (d.meals & m.bit || now < hour(m.from) || now >= hour(m.to)) continue;
    const ms = m.minutes * MIN;
    const included = m.bit === 1 && home?.stay?.kind === 'guest_house' && day > home.stay.day && home.stay.breakfastDay !== day;
    if (included && atHome) {
      const breakfastMs = GUEST_HOUSE_BREAKFAST.durationSeconds * 1000;
      if (now + breakfastMs <= Math.min(freeMs, hour(GUEST_HOUSE_BREAKFAST.closeHour), home.untilMs)) {
        if (now >= hour(GUEST_HOUSE_BREAKFAST.openHour)) return block('breakfast', breakfastMs, { energyDelta: GUEST_HOUSE_BREAKFAST.energy });
        return rest(hour(GUEST_HOUSE_BREAKFAST.openHour));
      }
    }
    const [, kind, id] = d.at.split(':') as [string, FoodKind, string];
    if (d.at.startsWith('food:') && (m.kinds as readonly string[]).includes(kind)) {
      const dishes = DISHES[kind].filter((x) => affordable(FOOD_PRICES[x] * 100));
      const dish = dishes[Math.floor(hash01(cp.seed ^ textHash(id) ^ day) * dishes.length)];
      if (dish && venueOpen(kind, now, ms) && now + ms <= freeMs) return block('meal', ms, { costCents: FOOD_PRICES[dish] * 100, energyDelta: MEAL_ENERGY, dish });
    }
    const venue = m.kinds.flatMap((k) => (f.food?.[k] ?? []).map(([vid, x, z]) => ({ k, vid, x, z, gap: Math.hypot(x - d.x, z - d.z) })))
      .filter((v) => v.gap < FOOD_REACH && DISHES[v.k].some((x) => affordable(FOOD_PRICES[x] * 100)))
      // pestrost: každý den jiné pořadí blízkých podniků, daleko se ale kvůli obědu nechodí
      .map((v) => ({ ...v, score: v.gap + 500 * hash01(cp.seed ^ v.vid ^ (day * 3 + m.bit)) }))
      .sort((a, b) => a.score - b.score || a.vid - b.vid)
      .slice(0, 3)
      .find((v) => {
        const there = way(v, d);
        return there !== undefined && now + there < hour(m.to) && venueOpen(v.k, now + there, ms) && now + there + ms + back(v, now + there + ms) <= freeMs;
      });
    if (venue) {
      const place = `food:${venue.k}:${venue.vid}`;
      const plan = near(d, venue) ? null : go(venue, place);
      if (plan) return plan;
      if (d.at !== place) return planAuto(cp, { ...d, x: venue.x, z: venue.z, at: place }, f, prefs);
    }
  }

  // --- volno: běh a výlety za dne a za sucha ---
  const dayEnd = Math.min(freeMs, hour(VISIT_TO));
  if (!wet && now >= hour(VISIT_FROM) && now < dayEnd) {
    if (d.at.startsWith('sight:') && !d.visited.includes(d.at.slice(6)) && now + nature.visitMin * MIN <= freeMs) return block('visit', nature.visitMin * MIN);
    if (nature.run && !d.ran && cp.energy.level > 45 && now + RUN_MS + back(d, now + RUN_MS) <= dayEnd) return block('run', RUN_MS, { meters: RUN_METERS });
    const workday = !!shift && pragueClock(shift.fromMs).day === day || !!d.shift?.endsWith(`:${day}`);
    if (d.visits < nature.visits + (workday ? 0 : 1) && cp.energy.level > 30) {
      const pick = f.sights
        .map((s) => ({ s, gap: Math.hypot(s.x - d.x, s.z - d.z) }))
        .filter(({ s, gap }) => gap < nature.reach && !d.visited.includes(s.id))
        .map(({ s, gap }) => ({ s, score: hash01(cp.seed ^ textHash(s.id) ^ (day * 8 + d.visits)) / (1 + gap / 1500) }))
        .sort((a, b) => b.score - a.score || (a.s.id < b.s.id ? -1 : 1))
        .slice(0, 3)
        .find(({ s }) => {
          const there = way(s, d), end = now + (there ?? Infinity) + nature.visitMin * MIN;
          return end <= dayEnd && end + back(s, end) <= freeMs;
        });
      if (pick) {
        const place = `sight:${pick.s.id}`;
        return near(d, pick.s) ? planAuto(cp, { ...d, at: place }, f, prefs) : go(pick.s, place)!;
      }
    }
  }

  // --- nic dalšího: domů, nebo odpočinek do další hranice ---
  if (home && !atHome) {
    const plan = near(d, home) ? planAuto(cp, { ...d, at: 'home' }, f, prefs) : go(home, 'home');
    if (plan) return plan;
  }
  const marks = [freeMs, wakeMs, hour(VISIT_FROM), ...MEALS.filter((m) => !(d.meals & m.bit)).map((m) => hour(m.from)), home?.untilMs ?? Infinity, hour(0, day + 1)];
  return rest(Math.min(...marks.filter((m) => m > now)));
}

/** Nový den vynuluje počítadla a denní rozpočet. */
function rollDay(cp: AutoCheckpoint, d: AutoDayState): void {
  const { day } = pragueClock(cp.atMs);
  if (d.day === day) return;
  d.day = day; d.meals = 0; d.visits = 0; d.ran = false;
  cp.spentCents = 0;
}

/** Zaplacený nocleh platí hned: přerušení na recepci nesmí vést k druhé platbě. */
function extendStay(d: AutoDayState, ms: number): void {
  if (!d.stay) return;
  // zaplacená je dnešní noc i ta zítřejší; dnešní snídaně už proběhla
  const { breakfastDay: _, ...stay } = d.stay;
  d.stay = { ...stay, day: pragueClock(ms).day, nights: 2 };
}

function finish(plan: AutoPlan, d: AutoDayState, startMs: number): void {
  d.x = plan.to.x; d.z = plan.to.z; d.at = plan.place;
  if (plan.what === 'meal') d.meals |= MEALS.find((m) => { const h = pragueClock(startMs).seconds / 3600; return h >= m.from && h < m.to; })?.bit ?? 0;
  if (plan.what === 'breakfast') { d.meals |= 1; if (d.stay) d.stay = { ...d.stay, breakfastDay: pragueClock(startMs).day }; }
  if (plan.what === 'visit') { d.visits++; d.visited = [...d.visited, plan.place.slice(6)].slice(-20); }
  if (plan.what === 'run') d.ran = true;
}

function entry(plan: AutoPlan, fromMs: number, toMs: number, complete: boolean, moneyCents: number): AutoEntry {
  const rides = plan.trip?.legs.filter((l) => l.mode !== 'walk') ?? [], share = (toMs - fromMs) / plan.opportunity.durationMs;
  const meters = Math.round((plan.opportunity.distanceMeters ?? 0) * share);
  return { what: plan.what, place: plan.place, fromMs, toMs, complete, interrupted: false,
    ...(meters ? { meters } : {}), ...(moneyCents ? { moneyCents } : {}), ...(plan.dish ? { dish: plan.dish } : {}),
    ...(rides.length ? { lines: rides.map((l) => l.line), stops: [rides[0].from, rides[rides.length - 1].to] as [string, string] } : {}) };
}

export interface AutoRun { checkpoint: AutoCheckpoint; day: AutoDayState; plan: AutoPlan | null; entries: AutoEntry[]; limited: boolean }
const ALL: readonly AutoKind[] = ['sleep', 'work', 'meal', 'walk', 'transit', 'leisure', 'wait'];

/** Posune samostatný život do untilMs. Dělený běh dá stejné bloky, peníze i místa jako běh vcelku. */
export function runAuto(source: { checkpoint: AutoCheckpoint; day: AutoDayState; plan?: AutoPlan | null }, untilMs: number,
  facts: AutoFacts, prefs: AutoPrefs, maxBlocks = 2048, onPlan?: (plan: AutoPlan) => void): AutoRun {
  let checkpoint: AutoCheckpoint = { ...source.checkpoint, usedOpportunityIds: [...source.checkpoint.usedOpportunityIds] };
  const day: AutoDayState = { ...source.day, visited: [...source.day.visited] };
  let plan = checkpoint.active ? source.plan ?? null : null;
  if (checkpoint.active && !plan) checkpoint = interruptAutoLife(checkpoint).checkpoint;
  const entries: AutoEntry[] = [];
  let blocks = 0;
  while (checkpoint.atMs < untilMs) {
    if (!plan) {
      if (blocks++ >= maxBlocks) return { checkpoint, day, plan, entries, limited: true };
      rollDay(checkpoint, day);
      plan = planAuto(checkpoint, day, facts, prefs);
      if (plan.shift) day.shift = plan.shift;
      if (plan.missed) day.missed = plan.missed;
      onPlan?.(plan);
    }
    const started = !checkpoint.active, from = checkpoint.atMs, spent = checkpoint.spentCents;
    const cost = plan.opportunity.costCents ?? 0;
    const endMs = checkpoint.active?.toMs ?? from + plan.opportunity.durationMs;
    const result = advanceAutoLife(checkpoint, Math.min(untilMs, endMs), [plan.opportunity], { allowedKinds: ALL, maxTransactionCents: cost, maxSpendCents: Number.MAX_SAFE_INTEGER, protectedBalanceCents: cost ? facts.reserveCents : 0 });
    // odmítnutý blok by se opakoval donekonečna
    if (result.limited || (started && !result.events.some((e) => e.kind === 'started'))) return { checkpoint, day, plan: null, entries, limited: true };
    checkpoint = result.checkpoint;
    if (started && plan.what === 'lodging') { checkpoint.spentCents = spent; extendStay(day, from); }
    if (started && plan.ticketUntilMs) day.ticketUntilMs = plan.ticketUntilMs;
    const done = !checkpoint.active;
    const money = (started ? -cost : 0) + (done ? plan.opportunity.incomeCents ?? 0 : 0);
    const next = entry(plan, from, checkpoint.atMs, done, money), last = entries[entries.length - 1];
    if (last && next.what === 'rest' && last.what === 'rest' && last.place === next.place && last.toMs === from) { last.toMs = next.toMs; last.complete = next.complete; }
    else entries.push(next);
    if (!done) break;
    finish(plan, day, plan.opportunity.availableFromMs);
    checkpoint.usedOpportunityIds = checkpoint.usedOpportunityIds.filter((id) => id !== plan!.opportunity.id);
    plan = null;
  }
  return { checkpoint, day, plan, entries, limited: false };
}

/** Převzetí řízení: rozpracovaný blok skončí teď. Za odpracovanou část směny náleží mzda, cesta končí na dosažitelném místě. */
export function stopAuto(run: AutoRun): AutoRun {
  const { plan } = run, active = run.checkpoint.active;
  if (!plan || !active) return { ...run, plan: null };
  const checkpoint = interruptAutoLife(run.checkpoint).checkpoint, day = { ...run.day }, entries = [...run.entries];
  const elapsed = checkpoint.atMs - active.fromMs, last = entries[entries.length - 1];
  if (last) entries[entries.length - 1] = { ...last, interrupted: true };
  if (plan.what === 'work') {
    const pay = Math.floor((plan.opportunity.incomeCents ?? 0) * elapsed / plan.opportunity.durationMs);
    checkpoint.moneyCents += pay;
    if (last && pay) entries[entries.length - 1] = { ...last, interrupted: true, moneyCents: (last.moneyCents ?? 0) + pay };
  }
  if (plan.trip) { Object.assign(day, tripSpot(plan.trip, elapsed, plan.from)); day.at = ''; }
  checkpoint.usedOpportunityIds = checkpoint.usedOpportunityIds.filter((id) => id !== plan.opportunity.id);
  return { ...run, checkpoint, day, plan: null, entries };
}

