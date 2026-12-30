import { NetworkTimeoutError, networkLabel, type NetworkLabel } from '../data/networkDeadline';
import { retryDelay } from '../world/tileRetry';

export const START_ATTEMPTS = 3;
/** Dynamický import neumí průběh stahování; limit je proto řádově delší než u souborů s daty. */
export const START_MODULE_TIMEOUT_MS = 120_000;

export interface StartLoadOptions {
  readonly attempts?: number;
  /** null = pokus řídí vlastní časovač úlohy (fetch s limitem nečinnosti). */
  readonly timeoutMs?: number | null;
  readonly delay?: (failed: number) => number;
  /** Zrušení ukončí běžící pokus i čekání na další; `load` ho dostane jako svůj signál. */
  readonly signal?: AbortSignal;
}

const moduleInflight = new Map<string, Promise<unknown>>();

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done);
});

async function attempt<T>(label: NetworkLabel, load: (signal: AbortSignal) => Promise<T>, timeoutMs: number | null,
  caller?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(caller?.reason);
  caller?.addEventListener('abort', abort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline: Promise<never> | undefined;
  if (timeoutMs !== null) {
    deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new NetworkTimeoutError(label, timeoutMs, false));
      }, timeoutMs);
    });
  }
  try {
    return deadline ? await Promise.race([load(controller.signal), deadline]) : await load(controller.signal);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    caller?.removeEventListener('abort', abort);
  }
}

/** Omezený počet pokusů s rostoucí prodlevou; časový limit se týká jednoho pokusu. */
export async function loadStart<T>(label: NetworkLabel, load: (signal: AbortSignal) => Promise<T>, options: StartLoadOptions = {}): Promise<T> {
  const attempts = options.attempts ?? START_ATTEMPTS;
  const timeoutMs = options.timeoutMs === undefined ? START_MODULE_TIMEOUT_MS : options.timeoutMs;
  const delay = options.delay ?? retryDelay;
  let last: unknown;
  for (let failed = 0; failed < attempts; failed++) {
    if (options.signal?.aborted) break;
    try {
      return await attempt(label, load, timeoutMs, options.signal);
    } catch (error) {
      last = error;
      if (failed + 1 >= attempts) break;
      await wait(delay(failed + 1), options.signal);
    }
  }
  throw last instanceof Error ? last : new Error(`${networkLabel(label)}: ${String(last)}`);
}

let devRetry = 0;

/**
 * Dynamický import s novou adresou po neúspěchu ve vývoji, kde si prohlížeč neúspěšný import
 * modulu pamatuje. V produkci po selhání startu tlačítko Zkusit znovu obnoví celou stránku.
 */
export async function importStartModule<T>(load: () => Promise<T>, devPath: string, signal: AbortSignal): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (signal.aborted || !import.meta.env.DEV || typeof location === 'undefined') throw error;
    const url = new URL(devPath, location.href);
    url.searchParams.set('retry', String(++devRetry));
    return import(/* @vite-ignore */ url.href) as Promise<T>;
  }
}

/**
 * Rozepsaný import se při dalším pokusu znovu nezahajuje; čeká se na stejný slib. Zaseknutý import nejde poznat
 * od pomalého stahování, celkové čekání (3 × limit) proto nezkracovat: na 1 Mb/s by start skončil chybou.
 */
function loadModuleOnce<T>(key: string, load: () => Promise<T>, devPath: string, signal: AbortSignal): Promise<T> {
  const pending = moduleInflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const holder: { promise?: Promise<T> } = {};
  holder.promise = importStartModule(load, devPath, signal).finally(() => {
    if (moduleInflight.get(key) === holder.promise) moduleInflight.delete(key);
  });
  const promise = holder.promise;
  moduleInflight.set(key, promise);
  return promise;
}

/** Načte modul s dlouhým limitem a bez souběžného opakování rozepsaného importu. */
export function startModule<T>(key: string, label: NetworkLabel, load: () => Promise<T>, devPath: string): Promise<T> {
  return loadStart(label, (signal) => loadModuleOnce(key, load, devPath, signal));
}
