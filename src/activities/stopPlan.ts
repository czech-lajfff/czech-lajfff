// Plán rozvozových zastávek s časovými okny (#255, sdílený s rozvozem zásilek #200). Čistá logika: časy v sekundách
// plynulého `time.abs`, dobu jízdy dodá volající (silniční graf), takže se nic nezkracuje ani neodhaduje tady.

export interface PlannedStop {
  id: number;
  /** domluvené okno: předání může začít mezi `from` a `to` */
  from: number;
  to: number;
  /** doba předání (s) */
  service: number;
}
export interface StopVisit {
  id: number;
  arrive: number;
  /** čekání před začátkem okna (s) */
  wait: number;
  /** o kolik začne předání po konci okna (s) */
  late: number;
  leave: number;
}
export interface StopPlan { visits: StopVisit[]; late: number; end: number }

/** doba jízdy (s) mezi zastávkami; `null` = výchozí místo */
export type TravelTime = (from: number | null, to: number) => number;

/** do tolika zastávek se zkoušejí všechna pořadí */
export const EXACT_STOPS = 7;

function visit(stop: PlannedStop, from: number | null, now: number, travel: TravelTime): StopVisit {
  const arrive = now + travel(from, stop.id), wait = Math.max(0, stop.from - arrive), begin = arrive + wait;
  return { id: stop.id, arrive, wait, late: Math.max(0, begin - stop.to), leave: begin + stop.service };
}

/** Rozpis daného pořadí: hráč si ho smí změnit a hned vidí, kam přijede pozdě. */
export function timeline(stops: readonly PlannedStop[], now: number, travel: TravelTime): StopPlan {
  const visits: StopVisit[] = [];
  let at = now, from: number | null = null, late = 0;
  for (const s of stops) {
    const v = visit(s, from, at, travel);
    visits.push(v);
    late += v.late; at = v.leave; from = s.id;
  }
  return { visits, late, end: at };
}

/**
 * Navrhne pořadí s nejmenším zpožděním, při shodě s nejdřívějším koncem. Víc zastávek než `EXACT_STOPS` seřadí podle
 * konce okna a pak je po jedné přesouvá, dokud se plán zlepšuje. Stejný vstup dává vždy stejné pořadí.
 */
export function planStops(stops: readonly PlannedStop[], now: number, travel: TravelTime): PlannedStop[] {
  const better = (a: { late: number; end: number }, b: { late: number; end: number }) => a.late < b.late || (a.late === b.late && a.end < b.end);
  let best = [...stops].sort((a, b) => a.to - b.to || a.id - b.id), score: { late: number; end: number } = timeline(best, now, travel);
  if (stops.length <= EXACT_STOPS) {
    const order: PlannedStop[] = [], left = [...best];
    const walk = (at: number, late: number): void => {
      // zpoždění ani čas dalšími zastávkami neklesnou
      if (!better({ late, end: at }, score)) return;
      if (!left.length) { best = [...order]; score = { late, end: at }; return; }
      for (let i = 0; i < left.length; i++) {
        const [s] = left.splice(i, 1), v = visit(s, order[order.length - 1]?.id ?? null, at, travel);
        order.push(s);
        walk(v.leave, late + v.late);
        order.pop();
        left.splice(i, 0, s);
      }
    };
    walk(now, 0);
    return best;
  }
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < best.length; i++) for (let j = 0; j < best.length; j++) {
      if (i === j) continue;
      const next = [...best];
      next.splice(j, 0, next.splice(i, 1)[0]);
      const s = timeline(next, now, travel);
      if (better(s, score)) { best = next; score = s; improved = true; }
    }
  }
  return best;
}
