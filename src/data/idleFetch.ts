import { networkDeadline, networkLabel, NetworkTimeoutError, type NetworkLabel } from './networkDeadline';

export interface IdleFetchOptions {
  readonly idleMs: number;
  readonly label: NetworkLabel;
  readonly cache?: RequestCache;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

export interface IdleFetchResult {
  readonly ok: boolean;
  readonly status: number;
  readonly bytes: ArrayBuffer | null;
}

export function idleFetchError(label: NetworkLabel, idleMs: number): Error {
  return new NetworkTimeoutError(label, idleMs, true);
}

/**
 * Stáhne odpověď s časovým limitem na čekání bez dat: hlavička a každý další kus těla
 * (stejně jako v roads/roadTimeout a IPR čtečce) limit obnoví; celková doba přenosu
 * není omezená. Volající si výsledek podle ok/status sám převede na chybu nebo null.
 */
export async function fetchIdleBytes(url: string, options: IdleFetchOptions): Promise<IdleFetchResult> {
  const { idleMs, label, cache, signal } = options;
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) abortFromCaller();
    else signal.addEventListener('abort', abortFromCaller, { once: true });
  }
  const watch = networkDeadline(idleMs, () => idleFetchError(label, idleMs));
  const timeout = watch.timeout.catch((error) => {
    controller.abort(error);
    throw error;
  });
  try {
    const responsePromise = fetchImpl(url, { signal: controller.signal, cache }).then((res) => {
      if (controller.signal.aborted) {
        void res.body?.cancel().catch(() => {});
        throw controller.signal.reason ?? idleFetchError(label, idleMs);
      }
      return res;
    });
    const res = await Promise.race([responsePromise, timeout]);
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, bytes: null };
    }
    watch.touch();
    if (!res.body) {
      const bytes = await Promise.race([res.arrayBuffer(), timeout]);
      return { ok: true, status: res.status, bytes };
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), timeout]);
        if (done) break;
        watch.touch();
        if (value?.byteLength) {
          chunks.push(value);
          length += value.byteLength;
        }
      }
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    }
    const out = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
    return { ok: true, status: res.status, bytes: out.buffer };
  } catch (error) {
    controller.abort(error);
    throw error;
  } finally {
    watch.stop();
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

/** Binární asset, bez kterého načítaný systém nemůže pokračovat. */
export async function requireIdleBytes(url: string, options: IdleFetchOptions): Promise<ArrayBuffer> {
  const { status, bytes } = await fetchIdleBytes(url, options);
  if (!bytes) throw new Error(`${networkLabel(options.label)}: HTTP ${status}`);
  return bytes;
}

export function decodeFetchJson<T>(bytes: ArrayBuffer): T {
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}
