// Stejně jako MissionRunner: stav a cíle bez vazby na scénu, čas dodává adaptér.
import type { Point } from './MissionRunner';

export interface SportPosition extends Point { readonly y: number }

export interface SportGate {
  /** Orientovaná úsečka a → b, průjezd má v XZ záporný → kladný vektorový součin. */
  readonly a: Point;
  readonly b: Point;
  readonly minY: number;
  readonly maxY: number;
  /** optional cumulative course distance; gates are an unbounded sequence, so the same format supports marathons */
  readonly splitMeters?: number;
}

export interface SportRoute {
  readonly id: string;
  readonly discipline: string;
  readonly gates: readonly SportGate[];
  /** Nejdelší přípustný 3D posun za jeden vzorek, v metrech. */
  readonly maxStep: number;
  /** Full mapped length and its split marks, in metres. Not bounded to short courses. */
  readonly distanceMeters?: number;
  readonly splitMeters?: readonly number[];
}

export interface SportSplit {
  readonly distanceMeters: number;
  readonly seconds: number;
}

interface Combo {
  readonly points: number;
  readonly multiplier: number;
  readonly lastTrick: string;
}

interface Running {
  readonly state: 'active';
  readonly route: SportRoute;
  readonly previous: SportPosition;
  readonly nextGate: number;
  readonly seconds: number;
  readonly score: number;
  readonly combo: Combo | null;
  readonly scoreOnly: boolean;
  readonly splits: readonly SportSplit[];
}

export interface SportResult {
  readonly routeId: string;
  readonly discipline: string;
  readonly seconds: number;
  readonly score: number;
  /** Průběžné utkání zapisuje pouze nejlepší skóre, ne délku do tabulky časovek. */
  readonly recordTime?: boolean;
  readonly splits?: readonly SportSplit[];
}

export type SportRun = Running | { readonly state: 'done'; readonly result: SportResult }
  | { readonly state: 'failed'; readonly reason: 'cancelled' | 'teleport' | 'mode' };

const copyPosition = ({ x, y, z }: SportPosition): SportPosition => ({ x, y, z });
const finitePosition = ({ x, y, z }: SportPosition) => Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);

export function startSportRun(route: SportRoute, position: SportPosition): SportRun {
  if (!route.gates.length || !Number.isFinite(route.maxStep) || route.maxStep <= 0 ||
      (route.distanceMeters !== undefined && (!Number.isFinite(route.distanceMeters) || route.distanceMeters <= 0)) ||
      (route.splitMeters !== undefined && (!Array.isArray(route.splitMeters) || route.splitMeters.some((m, i) =>
        !Number.isFinite(m) || m <= 0 || m >= (route.distanceMeters ?? Infinity) || (i > 0 && m <= route.splitMeters![i - 1])))) ||
      !finitePosition(position) || route.gates.some(({ a, b, minY, maxY }) =>
        ![a.x, a.z, b.x, b.z, minY, maxY].every(Number.isFinite) || (a.x === b.x && a.z === b.z) || minY > maxY)) {
    throw new RangeError('Neplatná sportovní trasa nebo výchozí poloha');
  }
  // Validate every optional gate marker separately; malformed route metadata must not poison a long event.
  if (route.gates.some(g => g.splitMeters !== undefined &&
      (!Number.isFinite(g.splitMeters) || g.splitMeters <= 0 || g.splitMeters > (route.distanceMeters ?? Infinity))))
    throw new RangeError('Neplatný mezičas sportovní trasy');
  return { state: 'active', route, previous: copyPosition(position), nextGate: 0, seconds: 0, score: 0, combo: null, scoreOnly: false, splits: [] };
}

/** Start utkání, které skončí podle výsledku, nikoli projetím časovkové brány. */
export function startSportScoreRun(id: string, discipline: string, position: SportPosition): SportRun {
  if (!id || !discipline || !finitePosition(position)) throw new RangeError('Neplatný sportovní zápas nebo výchozí poloha');
  const route: SportRoute = { id, discipline, gates: [], maxStep: 20 };
  return { state: 'active', route, previous: copyPosition(position), nextGate: 0, seconds: 0, score: 0, combo: null, scoreOnly: true, splits: [] };
}

/** Vrací zlomek kroku v místě průjezdu. Počítá i dojezd přesně na bránu, ale ne odjezd z ní. */
export function gateCrossing(from: SportPosition, to: SportPosition, { a, b, minY, maxY }: SportGate): number | null {
  const gx = b.x - a.x, gz = b.z - a.z;
  const before = gx * (from.z - a.z) - gz * (from.x - a.x);
  const after = gx * (to.z - a.z) - gz * (to.x - a.x);
  if (!(before < 0 && after >= 0)) return null;
  const f = before / (before - after);
  const x = from.x - a.x + (to.x - from.x) * f;
  const z = from.z - a.z + (to.z - from.z) * f;
  const along = x * gx + z * gz;
  const y = from.y + (to.y - from.y) * f;
  return along >= 0 && along <= gx * gx + gz * gz && y >= minY && y <= maxY ? f : null;
}

export function cancelSportRun(run: SportRun, reason: Extract<SportRun, { state: 'failed' }>['reason'] = 'cancelled'): SportRun {
  return run.state === 'active' ? { state: 'failed', reason } : run;
}

export function sampleSportRun(run: SportRun, position: SportPosition, dt: number, teleported = false): SportRun {
  if (run.state !== 'active') return run;
  const { previous, route } = run;
  if (teleported || !finitePosition(position) ||
      Math.hypot(position.x - previous.x, position.y - previous.y, position.z - previous.z) > route.maxStep) {
    return cancelSportRun(run, 'teleport');
  }
  if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Neplatný krok sportovní simulace');
  if (dt === 0) return run;
  if (run.scoreOnly) return { ...run, previous: copyPosition(position), seconds: run.seconds + dt };
  let nextGate = run.nextGate;
  let lastCrossing = 0;
  let splits = run.splits;
  // I několik očekávaných bran za jeden vzorek, ale jen ve skutečném pořadí průjezdu.
  while (nextGate < route.gates.length) {
    const f = gateCrossing(previous, position, route.gates[nextGate]);
    if (f === null || f <= lastCrossing) break;
    lastCrossing = f;
    const splitMeters = route.gates[nextGate].splitMeters;
    if (splitMeters !== undefined) splits = [...splits, { distanceMeters: splitMeters, seconds: run.seconds + dt * f }];
    nextGate++;
  }
  if (nextGate === route.gates.length) return {
    state: 'done',
    result: { routeId: route.id, discipline: route.discipline, seconds: run.seconds + dt * lastCrossing, score: run.score,
      ...(splits.length ? { splits } : {}) },
  };
  return { ...run, previous: copyPosition(position), nextGate, seconds: run.seconds + dt, splits };
}

/** Uzavře ručně ukončené utkání; rozpracované kombo zůstává nepřipsané. */
export function finishSportScoreRun(run: SportRun): SportRun {
  if (run.state !== 'active' || !run.scoreOnly) return run;
  return { state: 'done', result: {
    routeId: run.route.id, discipline: run.route.discipline, seconds: run.seconds,
    score: run.score, recordTime: false,
  } };
}

/** Adaptér posílá jednotlivé dokončené triky (ne stav drženého tlačítka). */
export function sportTrick(run: SportRun, trick: string, points: number): SportRun {
  if (run.state !== 'active' || !trick || !Number.isSafeInteger(points) || points <= 0) return run;
  const combo = run.combo;
  const total = (combo?.points ?? 0) + points;
  const multiplier = combo ? combo.multiplier + Number(combo.lastTrick !== trick) : 1;
  if (!Number.isSafeInteger(run.score + total * multiplier)) return run;
  return { ...run, combo: { points: total, multiplier, lastTrick: trick } };
}

export function sportLanding(run: SportRun, clean: boolean): SportRun {
  if (run.state !== 'active' || !run.combo) return run;
  const { points, multiplier } = run.combo;
  return { ...run, score: run.score + (clean ? points * multiplier : 0), combo: null };
}
