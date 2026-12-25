// Průběh závodu (#1144): odpočet, kontrolní body, pořadí, sjetí z trasy a konec. Čistá logika bez three.js a DOM.
import type { RaceTrack } from './raceTrack';

export const COUNTDOWN = 3;
/** mimo trasu dál než 90 m déle než 25 s = vzdání; limit celého závodu podle průměru 25 km/h */
export const RETIRE = { off: 90, seconds: 25, slowest: 25 / 3.6, grace: 60 } as const;

export interface Racer {
  id: string;
  /** ujetá vzdálenost od startu přes všechna kola (m), nejvýš k dalšímu kontrolnímu bodu */
  s: number;
  /** pořadí dalšího kontrolního bodu přes všechna kola */
  next: number;
  done: number | null;
  out: boolean;
  off: number;
}

export interface RaceState {
  phase: 'countdown' | 'running' | 'over';
  /** záporný při odpočtu, od startu kladný */
  t: number;
  racers: Racer[];
}

export const newRace = (ids: readonly string[]): RaceState => ({
  phase: 'countdown', t: -COUNTDOWN, racers: ids.map((id) => ({ id, s: 0, next: 0, done: null, out: false, off: 0 })),
});

export const checkpointCount = (tr: RaceTrack): number => tr.points.length * tr.laps;

/** kontrolní bod číslo i přes všechna kola */
export function checkpointAt(tr: RaceTrack, i: number): { x: number; z: number; s: number; radius: number } {
  const n = tr.points.length, p = tr.points[i % n];
  return { x: p.x, z: p.z, radius: p.radius, s: p.s + Math.floor(i / n) * tr.length };
}

/** číslo kola od 1 */
export const lapOf = (tr: RaceTrack, r: Racer): number => Math.min(tr.laps, Math.floor(r.next / tr.points.length) + 1);

export type RaceEvent = { type: 'go' } | { type: 'checkpoint' | 'lap' | 'finish' | 'out'; id: string };

/** Posune závod o dt; `where` dá polohu auta, nebo null, když jezdec auto opustil. */
export function advanceRace(st: RaceState, tr: RaceTrack, dt: number, where: (id: string) => { x: number; z: number } | null): RaceEvent[] {
  const ev: RaceEvent[] = [];
  if (st.phase === 'over' || !(dt > 0)) return ev;
  const before = st.t;
  st.t += dt;
  if (st.phase === 'countdown') {
    if (st.t < 0) return ev;
    st.phase = 'running';
    ev.push({ type: 'go' });
  }
  const count = checkpointCount(tr), limit = RETIRE.grace + tr.total / RETIRE.slowest;
  for (const r of st.racers) {
    if (r.done !== null || r.out) continue;
    const p = where(r.id);
    if (!p) { r.out = true; ev.push({ type: 'out', id: r.id }); continue; }
    const cp = checkpointAt(tr, r.next), at = tr.project(p.x, p.z, r.s, 120), was = r.s;
    if (at.dist < 40) r.s = Math.max(0, Math.min(cp.s, at.s));
    // cíl a kolo se počítají čárou napříč, ostatní body okruhem kolem středu
    const line = (r.next + 1) % tr.points.length === 0;
    const hit = line ? at.dist < cp.radius + 4 && at.s >= cp.s - 0.5 : Math.hypot(p.x - cp.x, p.z - cp.z) < cp.radius;
    if (hit) {
      r.s = cp.s; r.next++; r.off = 0;
      if (r.next === count) {
        // čas průjezdu mezi dvěma kroky, aby pořadí nezáviselo na délce kroku
        const moved = at.s - was, part = moved > 0.01 ? Math.max(0, Math.min(1, (cp.s - was) / moved)) : 1;
        r.done = Math.max(0, before) + (st.t - Math.max(0, before)) * part;
        ev.push({ type: 'finish', id: r.id });
        continue;
      }
      ev.push({ type: line ? 'lap' : 'checkpoint', id: r.id });
    }
    r.off = at.dist > RETIRE.off ? r.off + dt : 0;
    if (r.off > RETIRE.seconds || st.t > limit) { r.out = true; ev.push({ type: 'out', id: r.id }); }
  }
  if (st.racers.every((r) => r.done !== null || r.out)) st.phase = 'over';
  return ev;
}

/** Pořadí: dojetí podle času, pak jedoucí podle ujeté dráhy, nakonec ti, kdo nedojeli. */
export function standings(st: RaceState): Racer[] {
  return [...st.racers].sort((a, b) => {
    if (a.done !== null || b.done !== null) return (a.done ?? Infinity) - (b.done ?? Infinity);
    if (a.out !== b.out) return a.out ? 1 : -1;
    return b.s - a.s;
  });
}

export const placeOf = (st: RaceState, id: string): number => standings(st).findIndex((r) => r.id === id) + 1;
