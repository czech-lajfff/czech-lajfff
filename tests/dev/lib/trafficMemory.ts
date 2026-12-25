// Čistá logika detektoru růstu pro tests/dev/traffic-memory.ts.
// Detektor potřebuje aspoň tři vzorky po zahřátí: z kratšího okna nelze trvalý růst spolehlivě posoudit.
export interface MemorySample {
  minute: number;
  heap: number;
  collections: Record<string, number>;
}

export interface MemoryChange {
  key: string;
  from: number;
  to: number;
  values: number[];
  sustained: boolean;
}

export interface MemoryVerdict<T extends MemorySample = MemorySample> {
  error?: string;
  base?: T;
  last?: T;
  changes: MemoryChange[];
  failed: number;
  invalid: number;
  heapRatio?: number;
  heapGrowth?: boolean;
}

export const MEMORY_MIN_SAMPLES = 3;

export function evaluateMemorySpot<T extends MemorySample>(spot: string, snaps: T[], warmup: number): MemoryVerdict<T> {
  const after = snaps.filter((s) => s.minute >= warmup);
  if (after.length < MEMORY_MIN_SAMPLES) {
    const minutes = after.map((s) => s.minute).join(',') || 'žádné';
    return {
      error: `CHYBA ${spot}: po zahřátí ${warmup} min jsou potřeba aspoň ${MEMORY_MIN_SAMPLES} vzorky pro detekci růstu, ale jsou jen ${after.length} (${minutes})`,
      changes: [],
      failed: 0,
      invalid: 1,
    };
  }
  const base = after[0];
  const last = after[after.length - 1];
  const keys = new Set<string>([...Object.keys(base.collections), ...Object.keys(last.collections)]);
  const changes: MemoryChange[] = [];
  let failed = 0;
  for (const key of [...keys].sort()) {
    const from = base.collections[key] ?? 0;
    const to = last.collections[key] ?? 0;
    if (to === from) continue;
    const values = after.map((s) => s.collections[key] ?? 0);
    const tail = values.slice(-5);
    const risingTail = tail.length >= MEMORY_MIN_SAMPLES && tail.slice(1).every((v, i) => v > tail[i]);
    const sustained = to > from && to - from > Math.max(2, from * 0.1) && risingTail;
    changes.push({ key, from, to, values, sustained });
    if (sustained) failed++;
  }
  const heapRatio = last.heap / base.heap;
  const heapGrowth = heapRatio > 1.1;
  if (heapGrowth) failed++;
  return { base, last, changes, failed, invalid: 0, heapRatio, heapGrowth };
}

/** Návratový kód skriptu: neúplné měření je chyba vždy, nalezený růst jen s --strict. */
export function memoryExitCode(verdict: Pick<MemoryVerdict, 'failed' | 'invalid'>, strict: boolean): number {
  return (strict && verdict.failed > 0) || verdict.invalid > 0 ? 1 : 0;
}
