// Kabiny pracovních vozů Ultra mají každá asi 9 MB geometrie: načte se jen ta, do které hráč nastoupí, a když ji
// dlouho nepotřebuje, zase se uvolní. Logika bez three.js a DOM, test tests/unit/workCabLoader.test.ts.
import { retryDelay } from '../world/tileRetry';

/** kabina bez použití zůstane v paměti (ms); krátké vystoupení k práci ji nezahodí */
export const CAB_KEEP_MS = 180_000;

interface Entry<T> { value: T | null; loading: boolean; fails: number; retryAt: number; usedAt: number }

export class WorkCabLoader<K extends string, T> {
  private entries = new Map<K, Entry<T>>();
  constructor(private load: (key: K) => Promise<T>, private dispose: (value: T) => void, private now: () => number = () => performance.now()) {}

  /** každý snímek; `key` = kabina vozu, ve kterém hráč sedí, null = žádná */
  update(key: K | null): void {
    const now = this.now();
    if (key) {
      let e = this.entries.get(key);
      if (!e) this.entries.set(key, e = { value: null, loading: false, fails: 0, retryAt: 0, usedAt: now });
      e.usedAt = now;
      if (!e.value && !e.loading && now >= e.retryAt) this.fetch(key, e);
    }
    for (const [k, e] of this.entries) if (k !== key && !e.loading && now - e.usedAt > CAB_KEEP_MS) this.drop(k, e);
  }

  /** hotová kabina, nebo null */
  get(key: K): T | null { return this.entries.get(key)?.value ?? null; }
  *ready(): IterableIterator<[K, T]> { for (const [k, e] of this.entries) if (e.value) yield [k, e.value]; }

  /** Ultra skončila: uvolnit hned */
  clear(): void { for (const [k, e] of this.entries) if (!e.loading) this.drop(k, e); }

  private drop(key: K, e: Entry<T>): void {
    this.entries.delete(key);
    if (e.value) this.dispose(e.value);
  }

  private fetch(key: K, e: Entry<T>): void {
    e.loading = true;
    this.load(key).then((value) => { e.value = value; e.fails = 0; }, (error) => {
      e.retryAt = this.now() + retryDelay(++e.fails);
      console.warn('Ultra: kabina se nepodařila připravit, zkusím to znovu.', error);
    }).finally(() => { e.loading = false; });
  }
}
