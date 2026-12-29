// Rozpočet dodatečné práce snímku (streaming dlaždic, kroky stavby okolí): podle CPU snímku bez této práce, aby
// se do periody 60 Hz vešel i prohlížeč s dražším základem snímku (Firefox ~10–11 ms proti ~6 ms v Chromu).

/** cílová CPU snímku (ms): pod periodou 60 Hz s rezervou na kompozici prohlížeče */
export const CPU_TARGET = 13.5;
/** odhadovaná cena jednoho nedělitelného kroku stavby (letiště okolí, ms) */
const HEAVY_STEP_MS = 3;
/** maximální čas stavby zástavby okolí ve snímku (ms) */
export const RB_BUILD_MS = 3;

/** nejdelší čekání nedělitelného kroku na rezervu (ms): pak se provede i bez ní, aby stavba nestála (na pomalém
 *  stroji s dlouhými snímky tedy každý snímek) */
export const HEAVY_MAX_WAIT_MS = 120;
/** základ snímku (ms), nad kterým 60 Hz nejde dosáhnout ani bez dodatečné práce (softwarové WebGL v CI):
 *  pak plné rozpočty, aby se okolí a stavba nezdržovaly o snímky, které už nic nezachrání */
const SLOW_BASE_MS = 25;

/** perioda snímku (ms, klouzavý průměr), od které nejde o plynulost: softwarové WebGL v CI, kde kreslí proces GPU
 *  a CPU hlavního vlákna (a tedy `baseCpu`) zůstává nízké */
const SLOW_PERIOD_MS = 100;

/** rozpočet snímku pro dělitelnou práci po streamingu (stavba zástavby okolí), 0,5–`max` ms; při periodě snímku nad
 *  SLOW_PERIOD_MS desetina periody, aby stavba neběžela stovky snímků po sekundách */
export function buildBudget(baseCpu: number, streamed: number, max: number, periodMs: number): number {
  if (periodMs >= SLOW_PERIOD_MS) return Math.max(max, periodMs * 0.1);
  return workLeft(baseCpu, streamed, max);
}

/** klouzavý průměr periody snímku (jedna dlouhá pauza, např. skrytá karta, se započte nejvýš 500 ms) */
export function nextPeriod(prev: number, gap: number): number {
  return prev * 0.9 + Math.min(500, Math.max(0, gap)) * 0.1;
}

/** rozpočet streamingu dlaždic (ms) podle základu snímku: 1–4 ms, při pomalých snímcích desetina periody (WorldStream zpracuje vždy aspoň jeden krok) */
export function streamBudget(baseCpu: number, periodMs: number): number {
  if (periodMs >= SLOW_PERIOD_MS) return Math.max(4, periodMs * 0.1);
  if (baseCpu >= SLOW_BASE_MS) return 4;
  return Math.max(1, Math.min(4, CPU_TARGET - baseCpu));
}

/** vejde se do snímku nedělitelný krok stavby (po streamingu, který stál `streamed` ms), nebo už čekal dost dlouho? */
export function heavyStepOk(baseCpu: number, streamed: number, waited = 0): boolean {
  return baseCpu >= SLOW_BASE_MS || baseCpu + streamed + HEAVY_STEP_MS <= CPU_TARGET || waited >= HEAVY_MAX_WAIT_MS;
}

/** zbývající rozpočet snímku (ms) pro dělitelnou práci po streamingu (stavba zástavby okolí), 0,5–`max` ms */
export function workLeft(baseCpu: number, streamed: number, max: number): number {
  if (baseCpu >= SLOW_BASE_MS) return max;
  return Math.max(0.5, Math.min(max, CPU_TARGET - baseCpu - streamed));
}

/** Nedělitelná dávka má zaručený první krok. Další musí mít rezervu pro dosud nejdražší krok. */
export function runBudgetedSteps(step: () => boolean, frameStart: number, capMs: number, now = () => performance.now()): void {
  let at = now();
  const elapsed = at - frameStart;
  const end = Math.min(frameStart + capMs, at + workLeft(elapsed, 0, capMs));
  let reserve = 0.25;
  // Dává smysl i bez hotových vstupních dat nebo s hrubým rozlišením časovače.
  for (let i = 0; i < 8; i++) {
    if (step()) return;
    const after = now();
    reserve = Math.max(reserve, after - at);
    if (after + reserve > end) return;
    at = after;
  }
}

/** klouzavý průměr CPU snímku bez streamingu */
export function nextBaseCpu(prev: number, cpu: number, streamed: number): number {
  return prev * 0.9 + Math.max(0, cpu - streamed) * 0.1;
}
