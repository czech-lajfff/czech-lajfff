// Benchmark na zařízení s málem paměti: které úrovně zkoušet a co si pamatovat, kdyby prohlížeč stránku během
// měření ukončil. Čistá logika nad úložištěm, testy tests/unit/benchmarkSafety.test.ts.
import { applyPreset, graphicsOf, QUALITIES, type KeyValueStore, type Quality, type Settings } from '../settings/Settings';
import { guardedLevel, StartGuard, type Lowering } from '../settings/startGuard';

/** značka běžícího měření; zůstane, jen když stránka skončila sama */
export const RUN_KEY = 'prague-life-benchmark-run';
/** co benchmark ví z minula */
export const MEMORY_KEY = 'prague-life-benchmark';
/** s tolika GB (navigator.deviceMemory) nejvýš Střední, stejně jako `detectQuality` */
const LOW_MEMORY_GB = 4;
/**
 * Paměť JS (MB) po načtení Ultra, nad kterou se Ultra neměří. Zatím vypnuto: mez se určí z měření paměti Ultra.
 * Chrome hodnotu drží 20 minut v mezipaměti, proto se čte jednou, hned po načtení.
 */
export const ULTRA_HEAP_MB = Infinity;

/** Platí jen pro zařízení, kde prohlížeč hlásí nejvýš 8 GB: spotřeba JS je na všech strojích skoro stejná, liší se rezerva. */
export const heapTooBig = (heapMb: number | null, memory: number | undefined, limit = ULTRA_HEAP_MB): boolean =>
  heapMb !== null && heapMb > limit && memory !== undefined && memory <= 8;

/** prohlížeč nedal paměť, ale stránka běží dál (texty Chromu, Firefoxu a Safari) */
export const isOutOfMemory = (error: unknown): boolean => error instanceof Error && /out of memory|allocation/i.test(error.message);

const rank = (q: Quality): number => QUALITIES.indexOf(q);

export interface Plan {
  /** od nejvyšší; nízká je tu vždy */
  levels: readonly Quality[];
  /** proč se nezkouší všechny */
  reason: 'crash' | 'memory' | null;
}

/** `failed` = úroveň, při které stránka minule skončila; `all` = člověk chce zkusit všechno */
export function planLevels(memory: number | undefined, failed: Quality | null, all = false): Plan {
  const top = QUALITIES.length - 1;
  const crash = failed ? Math.max(0, rank(failed) - 1) : top, small = memory !== undefined && memory <= LOW_MEMORY_GB ? rank('medium') : top;
  const cap = all ? top : Math.min(crash, small);
  return { levels: QUALITIES.slice(0, cap + 1).reverse(), reason: all ? null : failed && crash <= small ? 'crash' : small < top ? 'memory' : null };
}

/** Stránka benchmarku startuje bez Ultra, jinak by mohla spadnout dřív, než začne měřit. Uloženého nastavení se to netýká. */
export function lighterStart(s: Settings, plan: Plan): Lowering | null {
  const from = guardedLevel(s), to = plan.levels.find((q) => q !== 'ultra')!;
  if (!from || rank(from) <= rank(to)) return null;
  return { settings: { ...applyPreset(s, to), qualityChosen: false }, from, to, own: graphicsOf(s) };
}

/** doporučení z úrovní změřených před Ultra */
export interface Safe { quality: Quality; fps: number }
interface Known { failed: Quality | null; safe: Safe | null }

function readKnown(store: KeyValueStore | null): Known {
  const known: Known = { failed: null, safe: null }, level = (x: unknown): x is Quality => QUALITIES.includes(x as Quality);
  try {
    const r = JSON.parse(store?.getItem(MEMORY_KEY) || 'null') as { failed?: unknown; safe?: { quality?: unknown; fps?: unknown } } | null;
    if (level(r?.failed)) known.failed = r.failed;
    if (level(r?.safe?.quality) && typeof r.safe.fps === 'number' && r.safe.fps > 0) known.safe = { quality: r.safe.quality, fps: r.safe.fps };
  } catch { /* poškozený záznam */ }
  // značka po pádu je novější než zápis
  known.failed = new StartGuard(store, RUN_KEY).previousFailure()?.level ?? known.failed;
  return known;
}
export const lastFailure = (store: KeyValueStore | null): Quality | null => readKnown(store).failed;

export class BenchmarkSafety {
  private known: Known;
  private guard: StartGuard;
  private level: Quality | null = null;

  constructor(private readonly store: KeyValueStore | null, private readonly hidden = (): boolean => typeof document !== 'undefined' && document.hidden) {
    this.known = readKnown(store);
    this.guard = new StartGuard(store, RUN_KEY);
    // při plném úložišti značka zůstane, jinak by se pád ztratil
    if (this.save()) this.write(RUN_KEY, '');
  }

  get failed(): Quality | null { return this.known.failed; }
  /** náhradní doporučení po pádu; jen lehčí úroveň, než při které stránka skončila */
  get safe(): Safe | null {
    const { failed, safe } = this.known;
    return failed && safe && rank(safe.quality) < rank(failed) ? safe : null;
  }

  /** začíná se měřit; platí nejtěžší úroveň, která už je v paměti */
  begin(level: Quality): void {
    this.level = level;
    this.guard.begin(level);
    // skrytou kartu smí prohlížeč ukončit; značka se zapíše až po návratu
    if (this.hidden()) this.guard.away(true);
  }
  /** měření skončilo samo nebo ho člověk přerušil */
  end(): void { this.level = null; this.guard.begin(null); }
  /** změřeno bez pádu až do téhle úrovně */
  passed(level: Quality): void {
    this.end();
    if (this.known.failed && rank(level) >= rank(this.known.failed)) { this.known.failed = null; this.save(); }
  }
  remember(safe: Safe): void { this.known.safe = safe; this.save(); }
  /** ztráta grafiky nebo pád simulace při měření: značka zůstane i po obnovení stránky */
  lost(): void { this.guard.fail(); }
  /** měření skončilo na nedostatku paměti, ale stránka běží dál */
  exhausted(): void {
    if (!this.level) return;
    this.known.failed = this.level;
    if (this.save()) this.end(); else this.lost();
  }
  /** zavření a skrytí stránky není pád */
  away(on: boolean): void { this.guard.away(on); }

  private save(): boolean { return this.write(MEMORY_KEY, JSON.stringify(this.known)); }
  private write(key: string, value: string): boolean { try { this.store?.setItem(key, value); return true; } catch { return false; } }
}
