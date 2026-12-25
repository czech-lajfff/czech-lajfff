// Domluvená okna rozvozu nákupů dodávkou (#255). Zákazníci si je vybírají nezávisle na tom, kdo bydlí blíž, takže
// nejkratší trasa nemusí být ta správná. Délka okna a rychlost jsou odhad pro simulaci, ne údaj konkrétní služby.
import type { PlannedStop, TravelTime } from './stopPlan';

export const WINDOW_LENGTH = 30 * 60;
/** hranice oken na celých pět minut */
export const WINDOW_STEP = 5 * 60;
/** průměrná rychlost dodávky ve městě (m/s), stejná jako v `deliveryLeg` */
const VAN_SPEED = 6;

/** odhad jízdy ze vzdušné vzdálenosti; trasu po síti hra počítá jen pro skutečně jeté úseky */
export const vanTravel = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z) * 1.4 / VAN_SPEED;
/** zaparkovat, zazvonit a donést tašky ode dveří dodávky (s) */
export const unloading = (bags: number): number => 120 + bags * 60;

/**
 * Přidělí zastávkám okna podle náhodného pořadí, které se dá celé stihnout: předpokládaný příjezd je 5 až 20 minut po
 * začátku okna. `clock` je denní čas (s) odpovídající `start`, aby okna začínala v celých pěti minutách na hodinách.
 */
export function deliveryWindows(stops: readonly { id: number; service: number }[], start: number, clock: number, travel: TravelTime, rnd: () => number): PlannedStop[] {
  const left = [...stops], windows: PlannedStop[] = [];
  let at = start, last: number | null = null;
  while (left.length) {
    const [s] = left.splice(Math.floor(rnd() * left.length), 1);
    at += travel(last, s.id);
    const shift = clock - start, from = Math.floor((at + shift - (1 + 2 * rnd()) * WINDOW_STEP) / WINDOW_STEP) * WINDOW_STEP - shift;
    windows.push({ ...s, from, to: from + WINDOW_LENGTH });
    at += s.service;
    last = s.id;
  }
  return windows;
}

/** „14:05“ z denního času v sekundách, i přes půlnoc */
export function dayClock(seconds: number): string {
  const m = Math.floor((((seconds % 86400) + 86400) % 86400 + 0.5) / 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
