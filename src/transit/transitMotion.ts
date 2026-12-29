// Pohyb vozu MHD podél trasy: rozjezd, brzdění k zastávce a k místu, před kterým má počkat. Bez světa, počítá ho i simulace provozu.
import { clamp, type Polyline } from '../core/util';

export type CarKind = 'tram' | 'funicular' | 'bus' | 'trolleybus' | 'ferry' | 'train';
export const MAX_V: Record<CarKind, number> = { tram: 11, funicular: 3.5, bus: 12, trolleybus: 12, ferry: 2.5, train: 20 };
export const ACCEL: Record<CarKind, number> = { tram: 1.4, funicular: 0.6, bus: 1.4, trolleybus: 1.4, ferry: 0.4, train: 0.7 };
export const DECEL: Record<CarKind, number> = { tram: 1.2, funicular: 0.6, bus: 1.3, trolleybus: 1.3, ferry: 0.35, train: 0.9 };
export const DWELL: Record<CarKind, number> = { tram: 14, funicular: 25, bus: 14, trolleybus: 14, ferry: 40, train: 25 };
/** Nejdelší celková doba stání tramvaje při jednom podržení dveří pro pěšího hráče u zastávky (s). */
export const TRAM_HOLD_MAX_SECONDS = 20;
/** Extra čas podržení dveří nad běžné stání tramvaje (s). */
export const TRAM_HOLD_EXTRA_SECONDS = TRAM_HOLD_MAX_SECONDS - DWELL.tram;
/** Vzdálenost pěšího hráče od označníku, kdy tramvaj jednou podrží dveře (m). */
export const TRAM_HOLD_DIST = 15;

export function shouldHoldTramDoors(state: {
  kind: CarKind;
  dwell: number;
  heldThisStop: boolean;
  riding: boolean;
  playerOnFoot: boolean;
  playerDist: number;
  standingOrApproaching: boolean;
  blockedBehind: boolean;
}): boolean {
  if (state.kind !== 'tram' || state.heldThisStop || state.riding || !state.playerOnFoot) return false;
  if (state.blockedBehind || state.dwell <= 0 || state.dwell > 3) return false;
  return state.playerDist <= TRAM_HOLD_DIST && state.standingOrApproaching;
}

export interface Mover {
  line: { track: Polyline; stopS: number[] };
  kind: CarKind;
  s: number;
  speed: number;
  dwell: number;
  /** index další zastávky */
  next: number;
  stoppedAt: number;
  length: number;
}

/** jak daleko za označníkem ještě autobus odbaví, když v zastávce stojí jiný vůz (m) */
const PLATFORM = 34;

/**
 * Odhad příjezdu k označníku po volné trati, v sekundách simulace.
 * Každý úsek má rozjezd, případnou jízdu stálou rychlostí a brzdění.
 * I u rozjetého vozu počítáme ze zbývající dráhy, aby samotné zpomalení
 * odhad neprodloužilo. Stání v cíli už do příjezdu nepatří.
 */
export function arrivalSeconds(car: Pick<Mover, 'kind' | 's' | 'next' | 'dwell' | 'line'>, target: number): number {
  const { kind, next, line: { stopS } } = car;
  if (target < next || target >= stopS.length) return Infinity;
  const max = MAX_V[kind], ramp = 1 / ACCEL[kind] + 1 / DECEL[kind];
  let seconds = Math.max(0, car.dwell) + (target - next) * DWELL[kind];
  let from = car.s;
  for (let i = next; i <= target; i++) {
    const distance = Math.max(0, stopS[i] - from);
    // Při krátké vzdálenosti vůz začne brzdit ještě před dosažením maxima.
    seconds += distance < max * max * ramp / 2
      ? Math.sqrt(2 * distance * ramp)
      : distance / max + max * ramp / 2;
    from = stopS[i];
  }
  return seconds;
}

/** Posune vůz o krok; před `hold` (m od začátku trasy) musí zastavit; `queued` = stojí za vozem, který odbavuje; `limit` = omezení rychlosti. Vrátí, jestli právě zastavil v zastávce nebo dojel na konec. */
export function drive(car: Mover, dt: number, hold = Infinity, queued = false, limit = Infinity): 'stop' | 'end' | null {
  const { kind, line } = car, nextS = car.next < line.stopS.length ? line.stopS[car.next] : line.track.length;
  const held = hold <= nextS, targetS = held ? hold : nextS;
  const reach = Math.sqrt(2 * DECEL[kind] * Math.max(0, targetS - car.s));
  const targetV = Math.min(MAX_V[kind], limit, held ? reach : Math.max(1, reach));
  car.speed += clamp(targetV - car.speed, -DECEL[kind] * 2.5 * dt, ACCEL[kind] * dt);
  // dva autobusy v zastávce odbavují současně, druhý už u označníku znovu nestaví
  if (queued && held && car.speed < 0.2 && kind !== 'tram' && car.next < line.stopS.length && nextS - car.s < PLATFORM && nextS - car.s > 0.3) {
    car.speed = 0;
    car.dwell = DWELL[kind];
    car.stoppedAt = car.next++;
    return 'stop';
  }
  const oldS = car.s;
  car.s += car.speed * dt;
  // ani diskrétní krok nesmí čáru přejet
  if (held && oldS <= targetS && car.s > targetS) { car.s = targetS; car.speed = 0; }
  if (car.s < nextS - 0.3) return null;
  if (car.next >= line.stopS.length) return 'end';
  car.s = nextS;
  car.speed = 0;
  car.dwell = DWELL[kind];
  car.stoppedAt = car.next++;
  return 'stop';
}

/** doba, za kterou řidič po upozornění začne brzdit (s) */
const REACTION = 1.5;
/** Má řidič začít brzdit? `gap` = metry do vozu před ním, `pace` = rychlost toho vozu; brzdí stejně jako ostatní vozy. */
export function brakeNow(kind: CarKind, speed: number, gap: number, pace: number): boolean {
  return speed > pace + 0.5 && gap < (speed * speed - pace * pace) / (2 * DECEL[kind]) + (speed - pace) * REACTION;
}
/** Vůz řízený hráčem nevjede do vozu před sebou: zastaví ho náraz v místě `wall`. Vrátí rychlost nárazu (m/s), 0 = nedotkl se. */
export function stopAtWall(car: { s: number; speed: number }, from: number, wall: { at: number; pace: number }): number {
  // vůz přemístěný jinam se s novým okolím teprve porovná
  if (car.s <= wall.at || from > wall.at + 1) return 0;
  const hit = Math.max(0, car.speed - wall.pace);
  car.s = Math.max(from, wall.at);
  car.speed = Math.min(car.speed, wall.pace);
  return hit;
}

/**
 * Polohy zastávek na trase v pořadí jízdy. Smyčkou projede linka dvakrát, proto se pro každou zastávku vybírá průjezd
 * tak, aby celá řada rostla a byla trase co nejblíž (jinak by vůz v zastávce poskočil zpátky).
 */
export function stopsAlong({ pts, cum }: Polyline, stops: readonly { x: number; z: number }[]): number[] {
  interface Pass { s: number; cost: number; from: number }
  const rows: Pass[][] = [];
  for (const { x, z } of stops) {
    const row: Pass[] = [], prev = rows.at(-1);
    let low: { s: number; d: number } | null = null, near = Infinity;
    const close = () => { if (low) row.push({ s: low.s, cost: low.d, from: -1 }); low = null; };
    for (let i = 0; i < pts.length - 2; i += 2) {
      const dx = pts[i + 2] - pts[i], dz = pts[i + 3] - pts[i + 1], l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - pts[i]) * dx + (z - pts[i + 1]) * dz) / l2, 0, 1), ex = x - pts[i] - dx * t, ez = z - pts[i + 1] - dz * t;
      // vzdálený úsek nic nezmění; odmocnina pro každý úsek trasy stála při startu nejvíc
      const least = Math.max(Math.abs(ex), Math.abs(ez));
      if (!low && least >= 60 && least >= near) continue;
      const d = Math.hypot(ex, ez);
      near = Math.min(near, d);
      // průjezd kolem zastávky končí, když se od ní trasa vzdálí
      if (low && d > low.d + 25) close();
      if (!low ? d < 60 : d < low.d) low = { s: cum[i / 2] + t * Math.sqrt(l2), d };
    }
    close();
    // zastávka mimo trasu: nejbližší místo jako dřív
    if (!row.length) for (let i = 0; i < pts.length; i += 2) if (Math.hypot(x - pts[i], z - pts[i + 1]) <= near + 1) { row.push({ s: cum[i / 2], cost: near, from: -1 }); break; }
    if (prev) for (const p of row) {
      let best = Infinity;
      prev.forEach((q, k) => { const c = q.cost + (p.s >= q.s - 0.3 ? 0 : 1000); if (c < best) { best = c; p.from = k; } });
      p.cost += best;
    }
    rows.push(row);
  }
  const out: number[] = [];
  let k = rows.length ? rows.at(-1)!.reduce((b, p, i, r) => (p.cost < r[b].cost ? i : b), 0) : 0;
  for (let i = rows.length - 1; i >= 0; i--) { const p = rows[i][k] ?? { s: 0, from: 0 }; out.unshift(p.s); k = p.from; }
  return out;
}
