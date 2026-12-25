import { IprFetchError } from '../data/ipr3d';
import { tileKey } from '../data/worldCodec.mjs';

const RETRY_MS = [1500, 3500];
const PARALLEL = 2;

/** Po vypršení lhůty se zobrazí původní geometrie. Rozpracovanou přípravu necháme doběhnout. */
export async function waitForIpr(first: Promise<unknown>): Promise<void> {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([first, new Promise<void>(resolve => { deadline = setTimeout(resolve, 3200); })]);
  } finally {
    clearTimeout(deadline);
  }
}

interface Entry<T> {
  first?: Promise<void>;
  value?: T;
  attempts: number;
  state: 'loading' | 'retry' | 'ready' | 'fallback';
  failure?: string;
}

/** Jeden požadavek sdílený mezi LOD. Náhrada se zobrazí po prvním neúspěchu, další pokusy běží na pozadí. */
export class IprTileCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly queue: (() => void)[] = [];
  private active = 0;

  constructor(private load: (tx: number, tz: number) => Promise<T | null>,
    private available: (tx: number, tz: number, value: T) => void,
    private unavailable: (tx: number, tz: number) => void) {}

  request(tx: number, tz: number): Promise<void> {
    const key = tileKey(tx, tz);
    const existing = this.entries.get(key);
    if (existing) return existing.first!;
    const entry: Entry<T> = { attempts: 0, state: 'loading' };
    const first = this.enqueue(tx, tz, entry);
    entry.first = first;
    this.entries.set(key, entry);
    return first;
  }

  hasRequested(tx: number, tz: number): boolean { return this.entries.has(tileKey(tx, tz)); }
  get(tx: number, tz: number): T | undefined { return this.entries.get(tileKey(tx, tz))?.value; }
  canRecover(tx: number, tz: number): boolean {
    const e = this.entries.get(tileKey(tx, tz));
    return !!e && (e.state === 'loading' || e.state === 'retry');
  }

  inspect() {
    return Object.fromEntries([...this.entries].map(([key, { attempts, state, failure }]) => [key, { attempts, state, failure }]));
  }

  private enqueue(tx: number, tz: number, entry: Entry<T>): Promise<void> {
    return new Promise<void>(resolve => {
      this.queue.push(() => {
        this.active++;
        void this.attempt(tx, tz, entry).finally(() => {
          this.active--;
          resolve();
          this.queue.shift()?.();
        });
      });
      if (this.active < PARALLEL) this.queue.shift()?.();
    });
  }

  private async attempt(tx: number, tz: number, entry: Entry<T>): Promise<void> {
    entry.state = 'loading';
    const retry = RETRY_MS[entry.attempts++];
    let data: T | null;
    try {
      data = await this.load(tx, tz);
    } catch (error) {
      entry.failure = error instanceof Error ? error.message : String(error);
      if (error instanceof IprFetchError && error.temporary && retry !== undefined) {
        entry.state = 'retry';
        setTimeout(() => void this.enqueue(tx, tz, entry), retry);
      } else this.fallback(tx, tz, entry);
      return;
    }
    if (data === null) {
      entry.failure = 'Katalog, vazba nebo geometrie IPR3 neodpovídá světu.';
      this.fallback(tx, tz, entry);
      return;
    }
    entry.value = data;
    entry.state = 'ready';
    try { this.available(tx, tz, data); }
    catch (error) {
      entry.failure = error instanceof Error ? error.message : String(error);
      this.fallback(tx, tz, entry);
    }
  }

  private fallback(tx: number, tz: number, entry: Entry<T>): void {
    entry.value = undefined;
    entry.state = 'fallback';
    this.unavailable(tx, tz);
  }
}
