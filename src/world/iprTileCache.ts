import { IprFetchError } from '../data/ipr3d';
import { iprRetryDelay } from '../data/iprRetry.mjs';
import { tileKey } from '../data/worldCodec.mjs';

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

/** Obnovení sítě (událost „online“) ukončí všechny odstupy; `onlineCount` zachytí i obnovu během běžícího pokusu. */
const waiting = new Set<() => void>();
let onlineCount = 0;
export function retryIprNow(): void {
  onlineCount++;
  for (const wake of [...waiting]) wake();
}

/** Odstup dalšího pokusu. Vrátí true, když ho zkrátila obnova sítě od začátku pokusu `since`. */
function pause(ms: number, since: number): Promise<boolean> {
  if (since !== onlineCount) return Promise.resolve(true);
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); waiting.delete(done); resolve(since !== onlineCount); };
    const timer = setTimeout(done, ms);
    waiting.add(done);
  });
}

/** Opakování zaměření bez usazení sdílejí nejvýš dvě místa, ať po výpadku nezahltí síť. */
const surveyQueue: (() => void)[] = [];
let surveying = 0;
async function surveyRetry<T>(load: () => Promise<T>): Promise<T> {
  if (surveying >= PARALLEL) await new Promise<void>(resolve => surveyQueue.push(resolve));
  else surveying++;
  try {
    return await load();
  } finally {
    const next = surveyQueue.shift();
    if (next) next();
    else surveying--;
  }
}

/** Zaměření bez usazení: po dočasné chybě ho zkoušíme mimo čekání dlaždice, dokud je `alive`. */
export async function loadIprSurvey<T>(load: () => Promise<T | null>, alive: () => boolean = () => true): Promise<T | null> {
  for (let attempt = 0, retry = false; ; retry = true) {
    let since = onlineCount;
    try {
      if (!retry) return await load();
      return await surveyRetry(async () => {
        since = onlineCount;
        return alive() ? load() : null;
      });
    } catch (error) {
      if (!(error instanceof IprFetchError && error.temporary) || !alive()) return null;
      attempt = await pause(iprRetryDelay(attempt), since) ? 0 : attempt + 1;
      if (!alive()) return null;
    }
  }
}

interface Entry<T> {
  first?: Promise<void>;
  value?: T;
  attempts: number;
  /** pořadí odstupu; obnova sítě ho vrací na začátek */
  backoff: number;
  state: 'loading' | 'retry' | 'ready' | 'fallback';
  failure?: string;
}

/** Jeden požadavek sdílený mezi LOD. Náhrada se zobrazí po prvním neúspěchu, další pokusy po dočasné chybě běží na pozadí bez omezení počtu. */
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
    const entry: Entry<T> = { attempts: 0, backoff: 0, state: 'loading' };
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
    entry.attempts++;
    const since = onlineCount;
    let data: T | null;
    try {
      data = await this.load(tx, tz);
    } catch (error) {
      entry.failure = error instanceof Error ? error.message : String(error);
      // Dočasný výpadek sítě nevede na trvalou náhradu; neúspěšné čtení se zopakuje.
      if (error instanceof IprFetchError && error.temporary) {
        entry.state = 'retry';
        void pause(iprRetryDelay(entry.backoff), since).then(online => {
          entry.backoff = online ? 0 : entry.backoff + 1;
          return this.enqueue(tx, tz, entry);
        });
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
