import { networkLabel, type NetworkLabel } from '../data/networkDeadline';
import { loadManifest } from '../data/manifestVersion';
import type { WorldManifest } from '../data/types';
import { decodeFetchJson, fetchIdleBytes } from '../data/idleFetch';
import { loadStart } from './startLoad';

type FetchImpl = typeof fetch;

/** Povolený čas bez jediného přijatého datového kusu (hlavička i další kus ho obnoví). */
export const START_IDLE_MS = 10_000;
/** Lhůta prvního pokusu o volitelný doplněk: zaseknutý požadavek se brzy nahradí novým. Další pokusy mají START_IDLE_MS. */
export const SUPPLEMENT_IDLE_MS = 4_000;
/** Bez volitelného doplňku simulace běží, proto na něj start po dokončení povinných dat čeká už jen tak dlouho. */
export const SUPPLEMENT_GRACE_MS = 4_000;

/** Stav, po kterém má smysl soubor číst znovu; 501 statický server neopraví. */
export const temporaryStatus = (status: number) => status === 408 || status === 429 || (status >= 500 && status !== 501);

export class StartHttpError extends Error {
  constructor(readonly label: NetworkLabel, readonly status: number) {
    super(`${networkLabel(label)}: HTTP ${status}`);
  }
}

function fetchBytes(url: string, label: NetworkLabel, cache: RequestCache | undefined, fetchImpl: FetchImpl, signal: AbortSignal, idleMs = START_IDLE_MS) {
  return fetchIdleBytes(url, { idleMs, label, fetchImpl, cache, signal });
}

/** Binární soubor startu s limitem nečinnosti a omezenými pokusy. */
export function startFetchBuffer(url: string, label: NetworkLabel, fetchImpl: FetchImpl = fetch): Promise<ArrayBuffer> {
  return loadStart(label, async (signal) => {
    const result = await fetchBytes(url, label, undefined, fetchImpl, signal);
    if (!result.ok) throw new StartHttpError(label, result.status);
    return result.bytes!;
  }, { timeoutMs: null });
}

/** JSON startu s limitem nečinnosti a omezenými pokusy. */
export function startFetchJson<T>(url: string, label: NetworkLabel, cache: RequestCache = 'default', fetchImpl: FetchImpl = fetch): Promise<T> {
  return loadStart(label, async (signal) => {
    const result = await fetchBytes(url, label, cache, fetchImpl, signal);
    if (!result.ok) throw new StartHttpError(label, result.status);
    return decodeFetchJson<T>(result.bytes!);
  }, { timeoutMs: null });
}

/** Seznam dlaždic; při nesouladu verze se jednou načte bez mezipaměti. */
export function startManifest(base: string, label: NetworkLabel, retrying: () => void, fetchImpl: FetchImpl = fetch): Promise<WorldManifest> {
  return loadManifest((cache) => startFetchJson<WorldManifest>(`${base}world/index.json`, label, cache, fetchImpl), retrying);
}

/** Volitelný doplněk startu: po dočasné chybě se zkouší znovu, trvalou chybu nebo zrušení nahradí null. */
export function startFetchSupplement(url: string, fetchImpl: FetchImpl = fetch, cancel?: AbortSignal): Promise<unknown> {
  let attempt = 0;
  return loadStart('doplněk MHD', async (signal) => {
    const idleMs = attempt++ ? START_IDLE_MS : SUPPLEMENT_IDLE_MS;
    const result = await fetchBytes(url, 'doplněk MHD', undefined, fetchImpl, signal, idleMs);
    if (result.ok) return decodeFetchJson(result.bytes!);
    if (temporaryStatus(result.status)) throw new StartHttpError('doplněk MHD', result.status);
    return null;
  }, { timeoutMs: null, signal: cancel }).catch(() => null);
}

/**
 * Doplňky se čtou souběžně s povinnými daty. Lhůta běží i po dobu, kdy požadavek čeká ve frontě za povinnými
 * soubory, proto se ruší až v pozdějším z časů: `SUPPLEMENT_GRACE_MS` po povinných datech a `START_IDLE_MS`
 * od začátku (po selhání povinných dat hned). Rychlý start to nezdrží.
 */
export function startSupplements(urls: readonly string[], required: Promise<unknown>, fetchImpl: FetchImpl = fetch): Promise<unknown[]> {
  const cancel = new AbortController();
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  void required.then(() => {
    if (!finished) timer = setTimeout(() => cancel.abort(), Math.max(SUPPLEMENT_GRACE_MS, started + START_IDLE_MS - Date.now()));
  }, () => cancel.abort());
  return Promise.all(urls.map(url => startFetchSupplement(url, fetchImpl, cancel.signal))).finally(() => {
    finished = true;
    clearTimeout(timer);
  });
}
