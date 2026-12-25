// Pražský místní čas (GameTime), nikoli čas od načtení scény nebo počet snímků.
export type LockKind = 'smichov' | 'manes' | 'stvanice-mala' | 'stvanice-velka';
export interface LockState {
  /** 0 = dolní voda, 1 = horní voda */
  level: number;
  /** otevření krajních vrat (0–1) */
  upper: number;
  lower: number;
  /** ujetý podíl dráhy od vjezdového konce, nebo null mimo cyklus */
  progress: number | null;
  upstream: boolean;
}

const ENTRY = 120, GATE = 60;
const EQUALIZE: Record<LockKind, readonly [number, number]> = {
  // Čistý čas ŘVC (18/12 min) už zahrnuje pohyb vrat, po minutě na každém konci.
  smichov: [16 * 60, 10 * 60],
  manes: [6 * 60, 6 * 60], // Pro Mánes se publikovaný údaj nepodařilo dohledat.
  'stvanice-mala': [10 * 60, 6 * 60],
  'stvanice-velka': [13 * 60, 13 * 60],
};
export const lockSeconds = (kind: LockKind, upstream: boolean) => 2 * (ENTRY + GATE) + EQUALIZE[kind][upstream ? 0 : 1];
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Změna hladiny výhradně mezi zavřenými vraty. */
export function lockCycle(kind: LockKind, elapsed: number, upstream: boolean): LockState {
  const close = ENTRY + GATE, fill = EQUALIZE[kind][upstream ? 0 : 1], equal = close + fill, leave = equal + GATE;
  const entry = clamp((close - elapsed) / GATE);
  const exit = clamp((elapsed - equal) / GATE);
  const k = clamp((elapsed - close) / fill);
  const progress = elapsed < 0 || elapsed >= leave + ENTRY ? null
    : elapsed < ENTRY ? 0.5 * (1 - (1 - elapsed / ENTRY) ** 2)
    : elapsed < leave ? 0.5 : 0.5 + 0.5 * ((elapsed - leave) / ENTRY) ** 2;
  return { level: upstream ? k : 1 - k, upper: upstream ? exit : entry,
    lower: upstream ? entry : exit, progress, upstream };
}

type Day = { y: number; m: number; d: number; wd: number };
const HOLIDAYS = new Set([101, 501, 508, 705, 706, 928, 1028, 1117, 1224, 1225, 1226]);
/** Velikonoce (gregoriánský kalendář), jen pro odhad běžného objednaného termínu na Mánesu. */
function workingDay({ y, m, d, wd }: Day): boolean {
  if (wd === 0 || wd === 6 || HOLIDAYS.has(m * 100 + d)) return false;
  if (m !== 3 && m !== 4) return true;
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const delta = Date.UTC(y, m - 1, d) - Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1);
  return delta !== -2 * 86400000 && delta !== 86400000;
}

/** Modelový provoz uvnitř ověřených oken SPS, nikoli rezervace či živé polohy.
 *  Smíchov: výletní sezóna 4–10, pravidelné dvojice průjezdů 9:00–20:31.
 *  Mánes: pouze modelové objednávky v pracovní den. Štvanice: celoročně 7–17. */
export function scheduledLock(kind: LockKind, today: Day, seconds: number): LockState {
  const [start, step, count, enabled] = kind === 'smichov'
    ? [9 * 3600, 45 * 60, 16, today.m >= 4 && today.m <= 10] as const
    : kind === 'manes' ? [10 * 3600, 3 * 3600, 2, workingDay(today)] as const
    : [7 * 3600 + (kind === 'stvanice-velka' ? 30 * 60 : 0), 3600, 10, true] as const;
  const slot = Math.floor((seconds - start) / step);
  if (!enabled || slot < 0 || slot >= count) return {
    level: 0, upper: 0, lower: enabled && slot < 0 ? clamp((seconds - start + GATE) / GATE) : 0,
    progress: null, upstream: true,
  };
  const elapsed = seconds - start - slot * step;
  const state = lockCycle(kind, elapsed, slot % 2 === 0);
  // Mezi jednotlivými sloty zavřeme výjezdová vrata, pak držíme poslední hladinu.
  const exit = 1 - clamp((elapsed - lockSeconds(kind, state.upstream)) / GATE);
  if (state.upstream) state.upper *= exit; else state.lower *= exit;
  // V předstihu otevřeme správná vrata pro další vjezd; hladina už odpovídá.
  if (slot + 1 < count) {
    const next = clamp((elapsed - step + GATE) / GATE);
    if (state.upstream) state.upper = Math.max(state.upper, next); else state.lower = Math.max(state.lower, next);
  }
  return state;
}
