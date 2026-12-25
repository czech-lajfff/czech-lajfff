import { BOX } from './trafficLogic';

/** Blokující vůz: hrana grafu čekání se počítá jen mezi skutečně stojícími auty. */
export interface TrafficWait {
  id: number;
  boxBy: number;
  wait: number;
}

/** Je vůz členem cyklu, nikoli jen ve frontě, která do něj vede? Bez alokací v průchodu. */
export function inWaitCycle(car: TrafficWait, cars: ReadonlyMap<number, TrafficWait>, minWait: number): boolean {
  let cur = car;
  for (let i = 0; i < cars.size; i++) {
    if (cur.wait < minWait || !cur.boxBy) return false;
    const next = cars.get(cur.boxBy);
    if (!next || next === cur) return false;
    if (next === car) return true;
    cur = next;
  }
  return false;
}

/** Aktivní rezervace uzlu: `nodeOdo` je ujetá vzdálenost vozu ve chvíli, kdy střed uzlu míjel, `half` poloviční šířka uzlu. */
export interface CycleReservation {
  on: boolean;
  nodeOdo: number;
  half: number;
}

/** Záď vozu už opustila uzel (stejná podmínka jako při uvolnění rezervace v `Traffic.buildLaneIndex`). */
export function reservationCleared(odo: number, nodeOdo: number, len: number, half: number): boolean {
  return odo - nodeOdo - len / 2 > half + BOX.extra;
}

/**
 * Smí řidič v čekajícím cyklu změnit výjezd příští křižovatky? Ne, dokud má aktivní rezervaci uzlu, který jeho záď
 * ještě neopustila (stejná podmínka vyklizení jako při uvolnění rezervace): změna trasy by změnila dráhu, kterou má
 * rezervovanou. Po úplném vyjetí z uzlu už prošlá rezervace budoucí výjezd neovlivní. `minNodeOdo` omezí kontrolu na
 * uzly, které vůz středem ještě nepřejel (rezervace projetého uzlu zůstává v `c.res` a chrání prostor za vozem).
 */
export function canRepickWaitCycle(
  res: readonly CycleReservation[], odo: number, len: number, minNodeOdo = -Infinity,
): boolean {
  return !res.some(r => r.on && r.nodeOdo >= minNodeOdo && !reservationCleared(odo, r.nodeOdo, len, r.half));
}

/** Doba stání podle důvodu HOLD v aktuálním čekání vozu (s). */
export interface WaitReasonTime {
  seconds: Map<number, number>;
}

export const newWaitReasonTime = (): WaitReasonTime => ({ seconds: new Map() });

/** Důvody, které samy o sobě nejsou chyba: přechod, červená, stání u okraje. */
export const OBVIOUS_WAIT_REASONS: readonly number[] = [1, 2, 8];

/** Toleranční mez součtu kroků: 1 200 kroků po 1/60 s je přesně 20 s, i když součet vyjde 20,000000000000146. */
const WAIT_EPS = 1e-9;

/**
 * Krok měření dlouhého čekání: když vůz stojí (`waiting`), připočte `dt` k důvodu `hold`; při
 * `waiting = false` čekání skončilo a mapu vynuluje. Vrací důvod, jehož vlastní doba právě přesáhla `limit`
 * a není mezi zjevnými důvody. Krátké přepnutí důvodu při rozjezdu (např. po čekání na červenou na box)
 * dlouhé čekání na box nezpůsobí, protože se počítá doba skutečně strávená daným důvodem.
 */
export function waitReasonStep(
  s: WaitReasonTime, waiting: boolean, hold: number, dt: number, limit = 20, ignored: readonly number[] = OBVIOUS_WAIT_REASONS,
): number | null {
  if (!waiting) { s.seconds.clear(); return null; }
  const now = (s.seconds.get(hold) ?? 0) + dt;
  s.seconds.set(hold, now);
  return now > limit + WAIT_EPS && !ignored.includes(hold) ? hold : null;
}
