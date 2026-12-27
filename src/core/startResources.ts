import { networkLabel, type NetworkLabel } from '../data/networkDeadline';
import { loadManifest } from '../data/manifestVersion';
import type { WorldManifest } from '../data/types';
import { decodeFetchJson, fetchIdleBytes } from '../data/idleFetch';
import { loadStart } from './startLoad';

type FetchImpl = typeof fetch;

/** Povolený čas bez jediného přijatého datového kusu (hlavička i další kus ho obnoví). */
export const START_IDLE_MS = 10_000;
/** Bez volitelného doplňku simulace běží, proto na něj start čeká kratší dobu a zkouší ho jen dvakrát. */
export const SUPPLEMENT_IDLE_MS = 4_000;
const SUPPLEMENT_ATTEMPTS = 2;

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

/** Volitelný doplněk startu: po dočasné chybě se zkouší znovu, trvalou chybu nahradí null. */
export function startFetchSupplement(url: string, fetchImpl: FetchImpl = fetch): Promise<unknown> {
  return loadStart('doplněk MHD', async (signal) => {
    const result = await fetchBytes(url, 'doplněk MHD', undefined, fetchImpl, signal, SUPPLEMENT_IDLE_MS);
    return result.ok ? decodeFetchJson(result.bytes!) : null;
  }, { timeoutMs: null, attempts: SUPPLEMENT_ATTEMPTS }).catch(() => null);
}
