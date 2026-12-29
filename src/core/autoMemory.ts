// Co si režim Auto pamatuje mezi spuštěními: dosažený stupeň a úsporný základ pro slabý stroj. Vlastní klíč mimo
// nastavení: uložené volby člověka se nemění. Po nové verzi nebo na jiném hardwaru se začíná znovu.
import type { GraphicsSettings } from '../settings/Settings';
import { readParts, type UltraPart } from '../settings/graphicsParts';

export const AUTO_KEY = 'prague-life-auto';
/** prvky Ultra vypnuté v úsporném základu (při živém přechodu se odpojí, po dalším spuštění se nenačtou); Auto je po jednom nepřepíná (stahují a překládají) */
export const ECONOMY_PARTS: readonly UltraPart[] = ['fineShadows', 'street', 'clouds', 'water', 'trees', 'grass', 'people', 'cars', 'transit'];
/** po tolika bězích s velkou rezervou se znovu zkusí plný základ */
export const GOOD_RUNS = 3;

export interface AutoMemory {
  /** verze a hardware, pro které záznam platí */
  machine: string;
  taken: number[];
  economy: boolean;
  /** běhy v úsporném základu s velkou rezervou */
  good: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;

export const freshMemory = (machine: string): AutoMemory => ({ machine, taken: [], economy: false, good: 0 });

export function readAutoMemory(storage: Store, machine: string): AutoMemory {
  try {
    const v = JSON.parse(storage?.getItem(AUTO_KEY) ?? 'null') as Partial<AutoMemory> | null;
    if (!v || v.machine !== machine) return freshMemory(machine);
    return {
      machine, economy: v.economy === true, good: Number.isInteger(v.good) ? v.good! : 0,
      taken: Array.isArray(v.taken) ? v.taken.filter((i) => Number.isInteger(i)) : [],
    };
  } catch { return freshMemory(machine); }
}

export function writeAutoMemory(storage: Store, memory: AutoMemory): void {
  try { storage?.setItem(AUTO_KEY, JSON.stringify(memory)); } catch { /* bez úložiště se jen nepamatuje */ }
}

/** člověk Auto vypnul: stupně z dřívějška se po dalším spuštění nesmí vrátit (úsporný základ je vlastnost stroje, zůstává) */
export const forgetSteps = (memory: AutoMemory): AutoMemory => (memory.taken.length ? { ...memory, taken: [] } : memory);

/**
 * Které stupně si pamatovat: po vrácení stupně hned, jinak až ustálené. Zátěž po spuštění nebo po návratu na kartu
 * by jinak příště začínala níž, než zařízení potřebuje, a návrat trvá i minuty.
 */
export function rememberSteps(memory: AutoMemory, taken: readonly number[], changed: boolean, settled: boolean): AutoMemory {
  const prefix = taken.every((v, i) => memory.taken[i] === v);
  if (prefix && taken.length === memory.taken.length) return memory;
  return (changed && prefix && taken.length < memory.taken.length) || settled ? { ...memory, taken: [...taken] } : memory;
}

/** obnoví naučené stupně do prázdného Auta (po průletu benchmarku, který ho na chvíli vypnul) */
export function resumeSteps(quality: { level: number; restore(taken: readonly number[]): void }, memory: AutoMemory): void {
  if (!quality.level) quality.restore(memory.taken);
}

/** nový základ (doporučení z průletu): Auto i jeho paměť začínají znovu; vrací prázdnou paměť téhož stroje */
export function relearnSteps(quality: { reset(): void }, memory: AutoMemory): AutoMemory {
  quality.reset();
  return freshMemory(memory.machine);
}

/** stínová mapa Ultra 4096² má s hloubkou 128 MB, 2048² čtvrtinu */
const ECONOMY_SHADOW_PX = 2048;
/** kreslené nastavení s úsporným základem; bez Ultra není co vypínat */
export const economyGraphics = <T extends GraphicsSettings>(g: T): T => g.ultraEffects
  ? { ...g, ultraOff: readParts([...g.ultraOff, ...ECONOMY_PARTS]), shadowMapSize: Math.min(g.shadowMapSize, ECONOMY_SHADOW_PX) as T['shadowMapSize'] } : g;

/** běh v úsporném základu skončil s rezervou; po několika takových se vrací plný základ */
export function goodRun(memory: AutoMemory): AutoMemory {
  const good = memory.good + 1;
  return good >= GOOD_RUNS ? { ...memory, economy: false, good: 0 } : { ...memory, good };
}
