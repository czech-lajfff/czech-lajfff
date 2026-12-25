import { LANDMARKS } from '../data/landmarks';
import { t } from '../i18n';
import { ARCHETYPES, BODIES } from '../people/archetypes';
import { bodyOf, generatePerson, type DressWeather } from '../people/generator';
import { PART } from '../people/rig';
import { toLocal } from '../geo/proj';
import { angleDiff, distance2D } from '../core/util';
import { entranceWaypoint } from './entranceAccess';
import { MissionRunner, type Mission, type Offer, type Point } from './MissionRunner';

export const GROUP_SIZE = 4;
export const STOP_SECONDS = 8;
export const STOP_RADIUS = 9;
export const ESCORT_RADIUS = 6;
export const MEET_RADIUS = 6;
export const TOUR_LIMIT = 180;
export const WAIT_DISTANCE = 10;
const TRAIL_STEP = 0.9;
/** v ohybu jsou body hustší, aby spojnice neřezala roh domu (m, rad) */
const BEND_STEP = 0.3, BEND = 0.35;
const MAX_STEP = 4;
const MAX_TRAIL = 60;

/** Od katalogových bodů (fasáda, sokl) posun na volnou dlažbu, ne dovnitř památky. */
export const GUIDE_STOPS = ([
  ['orloj', 16, -8, 8],
  ['hus', -4, 17, 5],
  ['tyn', -37, 5, 30],
] as const).map(([id, dx, dz, up]) => {
  const landmark = LANDMARKS.find(l => l.id === id)!;
  const [x, z] = toLocal(landmark.lat, landmark.lon);
  const entrance = id === 'tyn' ? entranceWaypoint(id) : undefined;
  return { id, get name() { return t(`guide.stop.${id}`); }, x: entrance?.x ?? x + dx, z: entrance?.z ?? z + dz,
    /** památka a výška nad zemí, kam se při výkladu dívají */
    look: { x, z, up } };
});

// Krátký placený výklad (5 minut v reálném měřítku); prodlužování prohlídky nezvyšuje odměnu.
// Podklad: veřejný ceník „Projdeme se Prahou“ 2026, 900 Kč/h za skupinu 1–6 osob.
export const GUIDE_BASE = Math.round(900 * 5 / 60);
const TOUR: Offer = {
  id: 'old-town-guide-v1', kind: 'guide', footOnly: true, base: GUIDE_BASE, limit: TOUR_LIMIT,
  objectives: GUIDE_STOPS.map(s => ({
    kind: 'escort', at: { x: s.x, z: s.z, radius: STOP_RADIUS }, radius: ESCORT_RADIUS, seconds: STOP_SECONDS, count: GROUP_SIZE,
  })),
};
/** Ve které části výkladu (s) se všichni ohlédnou k památce. */
export const showsStop = (progress: number) => progress >= STOP_SECONDS * 0.5 && progress < STOP_SECONDS * 0.8;
/** Kam se průvodce při výkladu dívá: ke skupině, při ukazování o kus natočený k památce. */
export function guideFacing(guide: Point, people: readonly Point[], look: Point, shows: boolean): number {
  const mid = (axis: 'x' | 'z') => people.reduce((a, p) => a + p[axis], 0) / people.length - guide[axis];
  const h = Math.atan2(mid('x'), mid('z')), side = angleDiff(h, Math.atan2(look.x - guide.x, look.z - guide.z));
  return h + (shows ? Math.max(-0.8, Math.min(0.8, side)) : 0);
}

/** Hledání stejného složení skupiny nesmí záviset na počasí, jinak by se po načtení uložené prohlídky lidé vyměnili. */
const MILD: DressWeather = { temp: 15 };
const TOUR_CYCLE = 100_000;

/** Čtyři turisté prohlídky číslo `tour`: každá prohlídka má jiné, uložená tytéž. Skupina je smíšená (nejvýš tři lidé
 * jednoho pohlaví), účes stejné barvy se neopakuje, jednu barvu vlasů mají nejvýš dva a nestojí vedle sebe.
 * Bez multi_draw potřebuje skupina jediný archetyp, aby se stejný LOD kreslil instančně; tělo a účes jsou pak společné
 * a liší se jen barvy a výška. Hledáme jen při vytvoření skupiny. */
export function touristSeeds(weather: DressWeather, sharedGeometry: boolean, tour = 0): number[] {
  const seed = (i: number) => 8087 + (tour % TOUR_CYCLE) * 7919 + i * 67;
  if (!sharedGeometry) return mixedSeeds(seed);
  const buckets: number[][] = Array.from({ length: ARCHETYPES.length }, () => []);
  for (let i = 0; ; i++) {
    // Nejpozději po (GROUP_SIZE - 1) * ARCHETYPES.length + 1 vzorcích bude některá skupina plná.
    const n = seed(i), bucket = buckets[generatePerson(n, weather, undefined, 'centre').arch];
    bucket.push(n);
    if (bucket.length === GROUP_SIZE) return bucket;
  }
}

function mixedSeeds(seed: (i: number) => number): number[] {
  const seeds: number[] = [], group: { female: boolean; hair: string; color: number }[] = [];
  for (let i = 0; seeds.length < GROUP_SIZE; i++) {
    const n = seed(i), body = BODIES[bodyOf(n)];
    if (body.kind === 'child') continue;
    const p = { female: body.female, hair: body.hair, color: generatePerson(n, MILD, undefined, 'centre').palette[PART.HAIR] };
    // po padesáti kandidátech stačí smíšené složení, hledání tak vždy skončí
    const strict = i < 50, same = group.filter(o => o.color === p.color);
    if (group.filter(o => o.female === p.female).length >= GROUP_SIZE - 1) continue;
    if (strict && (same.length > 1 || same.some(o => o.hair === p.hair) || group[group.length - 1]?.color === p.color)) continue;
    seeds.push(n);
    group.push(p);
  }
  return seeds;
}

export const offerTour = () => MissionRunner.offer(TOUR);
export const distance = distance2D;
export const inStop = (p: Point, stop: Point) => distance2D(p, stop) <= STOP_RADIUS;

/** Vrací false při skoku hráče nebo ztrátě skupiny i při běhání dokola (plná fronta). */
export function recordTrail(trail: Point[], last: Point, p: Point): boolean {
  if (distance2D(last, p) > MAX_STEP) return false;
  const end = trail[trail.length - 1], before = trail[trail.length - 2], step = distance2D(end, p);
  const bend = () => !!before && Math.abs(angleDiff(Math.atan2(end.x - before.x, end.z - before.z), Math.atan2(p.x - end.x, p.z - end.z))) > BEND;
  if (step >= TRAIL_STEP || (step >= BEND_STEP && bend())) trail.push({ x: p.x, z: p.z });
  return trail.length <= MAX_TRAIL;
}

export function pruneTrail(trail: Point[], cursors: number[]): void {
  // Za sebou nechat ještě poslední vzorek pro zaznamenávání dalších kroků.
  const n = Math.min(trail.length - 1, ...cursors);
  if (!n) return;
  trail.splice(0, n);
  for (let i = 0; i < cursors.length; i++) cursors[i] -= n;
}

export function paceSample(wasWaiting: boolean, gap: number): { waiting: boolean; roughEvents: number } {
  const waiting = gap > (wasWaiting ? 7 : WAIT_DISTANCE);
  return { waiting, roughEvents: Number(waiting && !wasWaiting) };
}

interface GuideActive {
  step: number; clock: number; progress: number; roughEvents: number; waiting: boolean;
  trail: Point[]; cursors: number[]; people: Point[];
}
export interface GuideSave { completed: number; best: number; active?: GuideActive }

const object = (p: unknown): p is Record<string, unknown> => !!p && typeof p === 'object' && !Array.isArray(p);
const between = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && n >= min && n <= max;
const integer = (n: unknown, min: number, max: number): n is number => between(n, min, max) && Number.isInteger(n);

function point(p: unknown): p is Point {
  const s = GUIDE_STOPS[0];
  return object(p) && between(p.x, s.x - 450, s.x + 450) && between(p.z, s.z - 450, s.z + 450);
}

export function sanitizeGuide(raw: unknown): GuideSave {
  const s = object(raw) ? raw : {};
  const completed = integer(s.completed, 0, Number.MAX_SAFE_INTEGER) ? s.completed : 0;
  const best = completed && integer(s.best, 1, 5) ? s.best : 0;
  const a = s.active;
  const trail = object(a) && Array.isArray(a.trail) ? a.trail : [];
  if (!object(a) || !integer(a.step, 0, GUIDE_STOPS.length - 1) || !between(a.clock, Math.max(0, a.step * STOP_SECONDS - 1e-6), TOUR_LIMIT) ||
      !between(a.progress, 0, Math.min(STOP_SECONDS, a.clock - a.step * STOP_SECONDS + 1e-6)) || a.progress >= STOP_SECONDS ||
      !integer(a.roughEvents, 0, 2) ||
      !trail.length || trail.length > MAX_TRAIL || !trail.every(point) ||
      trail.some((p, i, trail) => i > 0 && distance2D(p, trail[i - 1]) > MEET_RADIUS + TRAIL_STEP) ||
      !Array.isArray(a.cursors) || a.cursors.length !== GROUP_SIZE || !a.cursors.every(n => integer(n, 0, trail.length)) ||
      !Array.isArray(a.people) || a.people.length !== GROUP_SIZE || !a.people.every(point)) return { completed, best };
  const clone = ({ x, z }: Point) => ({ x, z });
  return { completed, best, active: {
    step: a.step, clock: a.clock, progress: a.progress, roughEvents: a.roughEvents, waiting: a.waiting === true,
    trail: trail.map(clone), cursors: [...a.cursors], people: a.people.map(clone),
  } };
}

export function resumeTour(a: GuideActive): Mission {
  return {
    ...MissionRunner.accept(offerTour(), { kind: 'foot' }),
    step: a.step, clock: a.clock, progress: a.progress, roughEvents: a.roughEvents,
  };
}
