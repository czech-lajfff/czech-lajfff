// Rozestupy chodců u přechodu: kam se kdo postaví, aby nestál v druhém, a kterým pruhem přejde. Čistá logika.

/** nejmenší vzdálenost os dvou stojících lidí (m); ramena dospělého mají asi půl metru */
export const STAND_GAP = 0.6;
/** pruhy na zebře (m od její osy, kladné vpravo ve směru chůze); zebra je široká 3,2 m */
export const LANES = [0.36, 1.08, -0.36, -1.08] as const;
/** rozestup dvou lidí za sebou ve stejném pruhu (m) */
export const LANE_GAP = 0.8;

export interface Place { x: number; z: number }

/**
 * Posun celé party (jednotlivec, nebo skupina) na první volné místo z `shifts`. Volné je, když každý člen stojí
 * aspoň `STAND_GAP` od všech v `taken` a jeho místo projde `fits`. Bez volného místa vrací null.
 */
export function freeShift(party: readonly Place[], shifts: readonly Place[], taken: readonly Place[],
  fits: (x: number, z: number) => boolean): Place | null {
  for (const s of shifts) {
    if (party.every((p) => taken.every((t) => Math.hypot(p.x + s.x - t.x, p.z + s.z - t.z) >= STAND_GAP))
      && party.every((p) => fits(p.x + s.x, p.z + s.z))) return s;
  }
  return null;
}

/** Pruh, ve kterém (pro všechna odsazení `offsets` členů) nikdo nejde; když jsou plné všechny, ten nejprázdnější. */
export function pickLane(used: readonly number[], offsets: readonly number[] = [0]): number {
  const edge = Math.max(...LANES) + 0.05;
  let best: number = LANES[0], least = Infinity;
  for (const lane of LANES) {
    if (offsets.some((o) => Math.abs(lane + o) > edge)) continue;
    const n = used.filter((u) => offsets.some((o) => Math.abs(lane + o - u) < STAND_GAP)).length;
    if (n < least) { least = n; best = lane; }
  }
  return best;
}
