// Výlet po Praze (aplikace v telefonu): zlatá cesta z docs/PLAN.md jako kroky s cíli a odměnami. Čistá logika
// (stav, pořadí, odměny, rozpoznání jízd) bez three.js a DOM; běh ve hře v Trip.ts.
import { LANDMARKS } from '../data/landmarks';
import { toLocal } from '../geo/proj';

/** kroky výletu v doporučeném pořadí (lze je splnit i jinak, odměna jen poprvé) */
export type TripStepId = 'orloj' | 'ticket' | 'bridge' | 'tram' | 'funicular' | 'petrin' | 'treat' | 'save';

export interface TripStep {
  id: TripStepId;
  /** cíl navigace v lokálních metrech (x = východ, z = jih); bez cíle = v telefonu nebo kdekoli */
  target?: [number, number];
  /** odměna za splnění (Kč) */
  reward: number;
}

/** Malostranská mostecká věž (střed rámce věže, world/landmarkRules.ts) */
const LESSER_BRIDGE_TOWER: [number, number] = [-1033.8, 21.41];
/** zastávky z public/data/transit.json (PID GTFS): tramvaj Malostranské náměstí a Újezd, lanovka Újezd a Petřín */
const TRAM_MALOSTRANSKE: [number, number] = [-1210.9, -51.4];
const TRAM_UJEZD: [number, number] = [-1203.3, 647.7];
const FUNI_UJEZD: [number, number] = [-1275.3, 538.8];
const FUNI_PETRIN: [number, number] = [-1767.6, 620.8];
/** místo z katalogu památek (src/data/landmarks.ts) */
const landmark = (id: string): [number, number] => { const l = LANDMARKS.find((q) => q.id === id)!; return toLocal(l.lat, l.lon) as [number, number]; };
export const ORLOJ = landmark('orloj');
const PETRIN_TOWER = landmark('petrin');

export const TRIP_STEPS: readonly TripStep[] = [
  { id: 'orloj', target: ORLOJ, reward: 50 },
  { id: 'ticket', reward: 50 },
  { id: 'bridge', target: LESSER_BRIDGE_TOWER, reward: 100 },
  { id: 'tram', target: TRAM_MALOSTRANSKE, reward: 100 },
  { id: 'funicular', target: FUNI_UJEZD, reward: 100 },
  { id: 'petrin', target: PETRIN_TOWER, reward: 100 },
  { id: 'treat', reward: 50 },
  { id: 'save', reward: 50 },
];
/** odměna za celý výlet navíc */
export const TRIP_BONUS = 500;

export interface TripState { done: TripStepId[] }

const IDS = new Set<string>(TRIP_STEPS.map((s) => s.id));

/** stav z uložené hry: jen známé kroky, každý jednou, v pořadí výletu; nečitelný = nový výlet */
export function sanitizeTrip(raw: unknown): TripState {
  const d = typeof raw === 'object' && raw !== null && Array.isArray((raw as { done?: unknown }).done) ? (raw as { done: unknown[] }).done : [];
  const set = new Set(d.filter((x): x is TripStepId => typeof x === 'string' && IDS.has(x)));
  return { done: TRIP_STEPS.filter((s) => set.has(s.id)).map((s) => s.id) };
}

/** první nesplněný krok v pořadí výletu, null = výlet hotový */
export function nextStep(s: TripState): TripStep | null {
  return TRIP_STEPS.find((st) => !s.done.includes(st.id)) ?? null;
}

/** splnění kroku: nový stav a odměna (krok + bonus za poslední krok); opakované splnění nic nedá */
export function markDone(s: TripState, id: TripStepId): { state: TripState; reward: number; finished: boolean } {
  if (s.done.includes(id)) return { state: s, reward: 0, finished: false };
  const state = sanitizeTrip({ done: [...s.done, id] });
  const finished = state.done.length === TRIP_STEPS.length;
  return { state, reward: TRIP_STEPS.find((st) => st.id === id)!.reward + (finished ? TRIP_BONUS : 0), finished };
}

const near = (x: number, z: number, p: [number, number], r: number) => Math.hypot(x - p[0], z - p[1]) <= r;

/** Průchod od Staroměstské věže k Malostranské musí vést po mostovce, ne po vodě nebo pod mostem. */
const OLD_BRIDGE_TOWER: [number, number] = [-550.56, 147.88]; // střed brány podle world/landmarkRules.ts
const OLD_TOWN_APPROACH: [number, number] = [-505, 158];

export interface BridgePoint { x: number; y: number; z: number }

export function bridgeCrossing(prev: BridgePoint | null, pos: BridgePoint, dt: number): BridgePoint | 'done' | null {
  const x = pos.x, z = pos.z;
  if (!Number.isFinite(x + pos.y + z) || x < -1060 || x > -480) return null;
  const axisZ = OLD_TOWN_APPROACH[1] + (x - OLD_TOWN_APPROACH[0]) *
    (LESSER_BRIDGE_TOWER[1] - OLD_TOWN_APPROACH[1]) / (LESSER_BRIDGE_TOWER[0] - OLD_TOWN_APPROACH[0]);
  // Osa mostu se oproti přímé spojnici věží obloukem vychyluje až o 19 m.
  if (Math.abs(z - axisZ) > 25) return null;
  // Výšku kontroluj nad řekou až na plošině: nájezd od Starého Města klesá pod 8 m.
  if (x < -690 && x > -820 && pos.y < 8) return null;
  // Rezerva na kolize a doskok; taxi a jiné skoky v poloze rozpracovaný přechod zruší.
  if (!prev || Math.hypot(x - prev.x, z - prev.z) > 1 + 8 * dt || Math.abs(pos.y - prev.y) > 2) {
    // Taxi vysadí cestujícího mimo okruh na náměstí. Průchod samotnou branou také stačí.
    return near(x, z, OLD_TOWN_APPROACH, 25) || near(x, z, OLD_BRIDGE_TOWER, 7) ? { x, y: pos.y, z } : null;
  }
  return near(x, z, LESSER_BRIDGE_TOWER, 25) ? 'done' : { x, y: pos.y, z };
}

interface RideStop { name: string; x: number; z: number }

export interface TripTransitLine {
  kind: string;
  short: string;
  headsign: string;
  night?: boolean;
  stops: readonly RideStop[];
  active?: boolean;
}

export interface TripTramInfo {
  lines: string[];
  headsigns: string[];
  /** Seskupení linek podle konečné, aby telefon zobrazil všechny směry přehledně. */
  groups: { headsign: string; lines: string[] }[];
}

/** Tramvajové linky a směry ze skutečného jízdního řádu, které jedou z Malostranského náměstí na Újezd. */
export function tripTramServices(lines: readonly TripTransitLine[]): TripTramInfo | null {
  const matches = lines.filter((line) => line.kind === 'tram' && line.stops.some((from, i) =>
    from.name === 'Malostranské náměstí' && rideGoal('tram', line.stops, i) === 'tram'));
  if (!matches.length) return null;
  const active = matches.filter((line) => line.active);
  const chosen = active.length ? active : matches.some((line) => !line.night) ? matches.filter((line) => !line.night) : matches;
  const sorted = [...chosen].sort((a, b) => (Number(a.short) || Infinity) - (Number(b.short) || Infinity) || a.short.localeCompare(b.short));
  const numbers: string[] = [];
  const headsigns: string[] = [];
  const byHeadsign = new Map<string, string[]>();
  for (const line of sorted) {
    if (line.short && !numbers.includes(line.short)) numbers.push(line.short);
    if (line.headsign && !headsigns.includes(line.headsign)) headsigns.push(line.headsign);
    if (line.short && line.headsign) {
      const list = byHeadsign.get(line.headsign);
      if (list) { if (!list.includes(line.short)) list.push(line.short); }
      else byHeadsign.set(line.headsign, [line.short]);
    }
  }
  const groups = [...byHeadsign.entries()].map(([headsign, list]) => ({ headsign, lines: list }));
  return numbers.length ? { lines: numbers, headsigns, groups } : null;
}

/** Výlet uznává trasu mezi skutečnými zastávkami téhož spoje, ne výstup v jejich okolí. */
export function rideStep(kind: string, from?: RideStop, to?: RideStop): TripStepId | null {
  if (!from || !to) return null;
  if (kind === 'tram' && from.name === 'Malostranské náměstí' && to.name === 'Újezd' &&
      near(from.x, from.z, TRAM_MALOSTRANSKE, 100) && near(to.x, to.z, TRAM_UJEZD, 100)) return 'tram';
  if (kind === 'funicular' && from.name === 'Újezd' && to.name === 'Petřín' &&
      near(from.x, from.z, FUNI_UJEZD, 30) && near(to.x, to.z, FUNI_PETRIN, 30)) return 'funicular';
  return null;
}

/** Krok, který může jízda z této zastávky ještě splnit (cíl leží na trase spoje před hráčem). */
export function rideGoal(kind: string, stops: readonly RideStop[], from: number): TripStepId | null {
  for (let i = from + 1; i < stops.length; i++) {
    const id = rideStep(kind, stops[from], stops[i]);
    if (id) return id;
  }
  return null;
}

/** Mez snímkového posunu po koleji: rychlost tramvaje + rezerva pro docvaknutí na zastávku. */
export function continuousRide(prev: number, next: number, dt: number): boolean {
  const delta = next - prev;
  return delta >= 0 && delta <= 12 * dt + 0.4;
}
