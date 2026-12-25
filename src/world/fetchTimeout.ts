/** Limit nečinnosti stahování dat okolí ve workerech: hlavička i každý kus těla ho obnoví. */
export const REGION_FETCH_TIMEOUT_MS = 30_000;

export interface FetchTimeoutOptions {
  /** volitelné zrušení zvenčí (např. nový pokus Regionu) */
  signal?: AbortSignal;
  /** zavolá se po hlavičkách a po každém přijatém kusu těla (pro obnovení lhůty na hlavním vlákně) */
  onActivity?: () => void;
}

/**
 * Stáhne URL jako ArrayBuffer s limitem na dobu bez přijatých dat.
 * Hlavička odpovědi i každý další kus těla lhůtu obnoví; ustrnulý přenos se přeruší
 * a pozdní odpověď se už nečte.
 */
export async function fetchArrayBufferWithTimeout(
  url: string, timeoutMs: number, timeoutMessage: string, options: FetchTimeoutOptions = {},
): Promise<ArrayBuffer> {
  const { signal, onActivity } = options;
  if (signal?.aborted) throw signal.reason ?? new DOMException('Přenos byl přerušen.', 'AbortError');
  const controller = new AbortController();
  const abort = (reason: unknown) => { if (!controller.signal.aborted) controller.abort(reason); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectTimeout!: (error: Error) => void;
  const timeout = new Promise<never>((_, reject) => { rejectTimeout = reject; });
  const arm = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      const error = new Error(timeoutMessage);
      abort(error);
      rejectTimeout(error);
    }, timeoutMs);
  };
  let stopAbort = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    if (!signal) return;
    const onAbort = () => {
      const reason = signal.reason ?? new DOMException('Přenos byl přerušen.', 'AbortError');
      abort(reason);
      reject(reason);
    };
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener('abort', onAbort, { once: true });
    stopAbort = () => signal.removeEventListener('abort', onAbort);
  });
  const touch = () => {
    arm();
    onActivity?.();
  };
  arm();
  try {
    const responsePromise = fetch(url, { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) {
        // Hlavičky mohou dorazit až po lhůtě i přes abort; pozdní tělo už nečíst.
        void response.body?.cancel().catch(() => {});
        throw controller.signal.reason;
      }
      return response;
    });
    const response = await Promise.race([responsePromise, timeout, cancelled]);
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new Error(`HTTP ${response.status}`);
    }
    touch();
    if (!response.body) return await Promise.race([response.arrayBuffer(), timeout, cancelled]);
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timeout, cancelled]);
      if (done) break;
      touch();
      chunks.push(value);
      length += value.byteLength;
    }
    const bytes = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
    return bytes.buffer;
  } catch (error) {
    abort(error);
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    stopAbort();
  }
}
