// Podrobný model vozů MHD (do NEAR_M od kamery) se staví jen pro druhy vozů, které jsou poblíž, každý druh do vlastní
// dávky. Všechny druhy naráz by na grafické kartě zabraly 260 MB. Než je dávka hotová, kreslí se střední model.
import type { UltraCars, UltraCarSource } from '../vehicles/ultra/UltraCars';

/** od této vzdálenosti vozu od kamery (m) se jeho podrobný model připraví */
export const NEAR_LOAD_M = 50;
/** po tolika ms bez vozu v dosahu se dávka zahodí */
export const NEAR_KEEP_MS = 30_000;

/** druh vozu z klíče článku: `modern-1` → `modern`, `train-head-0` → `train` */
export const coachGroup = (key: string): string => key.replace(/(-(head|mid|tail))?-\d+$/, '');

interface Batch { cars?: UltraCars; source?: UltraCarSource; seen: number }

export class NearCoaches {
  private readonly batches = new Map<string, Batch>();
  /** `build` = postavit, nahrát a zapojit do scény podrobné modely článků `keys` */
  constructor(private readonly keys: readonly string[], private readonly build: (group: string, keys: string[]) => Promise<UltraCars>) {}

  /** nový snímek: místa v dávkách se přidělují znovu, dlouho nepotřebné dávky se zahodí */
  begin(now: number): void {
    for (const [group, b] of this.batches) {
      if (b.cars && now - b.seen > NEAR_KEEP_MS) { b.cars.dispose(); this.batches.delete(group); continue; }
      b.cars?.frame(); b.source?.begin();
    }
  }
  end(): void { for (const b of this.batches.values()) b.source?.end(); }

  /** dávka pro článek `key` ve vzdálenosti √d2; undefined = zatím jen střední model */
  source(key: string, d2: number, now: number): UltraCarSource | undefined {
    if (d2 > NEAR_LOAD_M * NEAR_LOAD_M) return undefined;
    const group = coachGroup(key);
    let b = this.batches.get(group);
    if (!b) this.batches.set(group, b = this.start(group, now));
    b.seen = now;
    return b.source;
  }

  /** kolik dávek se ještě staví (pro testy a snímky) */
  get pending(): number { return [...this.batches.values()].filter((b) => !b.cars).length; }

  clear(): void {
    for (const b of this.batches.values()) b.cars?.dispose();
    this.batches.clear();
  }

  private start(group: string, now: number): Batch {
    const batch: Batch = { seen: now };
    this.build(group, this.keys.filter((k) => coachGroup(k) === group)).then((cars) => {
      // mezitím mohla přijít `clear`
      if (this.batches.get(group) !== batch) { cars.dispose(); return; }
      batch.cars = cars; batch.source = cars.source(); batch.source.begin();
    }).catch((error) => {
      console.warn(`Ultra: podrobný vůz ${group}`, error);
      // další pokus až po chvíli, jinak by se stavěl každý snímek
      setTimeout(() => { if (this.batches.get(group) === batch) this.batches.delete(group); }, NEAR_KEEP_MS);
    });
    return batch;
  }
}
