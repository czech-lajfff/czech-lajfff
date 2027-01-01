import type { RoadLevels } from '../data/roadCodec.mjs';
import { networkDeadline } from '../data/networkDeadline';
import { unpackRoads } from '../data/roadPack.mjs';

// Čtyři sekundy na hlavičky nebo skutečnou nečinnost těla roads.bin. Průběžný pomalý přenos
// může trvat déle; při dočasné chybě opakujeme jen jednou.
const REQUEST_MS = 4000;
const RETRY_MS = 400;
// Navíc čas na spuštění workeru, sestavení grafu a předání polí.
export const ROAD_WORKER_MS = 2 * REQUEST_MS + RETRY_MS + 4000;

class RoadHttpError extends Error {
  constructor(readonly status: number) { super(`HTTP ${status}`); }
  get temporary(): boolean { return this.status === 408 || this.status === 429 || this.status >= 500; }
}

async function attempt(url: string, onActivity?: () => void, cancel?: AbortSignal): Promise<ArrayBuffer> {
  cancel?.throwIfAborted();
  const controller = new AbortController();
  const { signal } = controller;
  const onCancel = () => controller.abort(cancel!.reason);
  cancel?.addEventListener('abort', onCancel, { once: true });
  const watch = networkDeadline(REQUEST_MS, () => new Error('Vypršela lhůta pro roads.bin.'));
  const timeout = watch.timeout.catch(error => {
    controller.abort(error);
    throw error;
  });
  const touch = () => {
    watch.touch();
    onActivity?.();
  };
  try {
    const responsePromise = fetch(url, { signal }).then(response => {
      if (signal.aborted) {
        // Hlavičky mohou dorazit až po lhůtě i přes abort; pozdní tělo už nečíst.
        void response.body?.cancel().catch(() => {});
        throw signal.reason;
      }
      return response;
    });
    const response = await Promise.race([responsePromise, timeout]);
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new RoadHttpError(response.status);
    }
    touch();
    if (!response.body) return await Promise.race([response.arrayBuffer(), timeout]);
    const reader = response.body.getReader(), chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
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
    controller.abort();
    throw error;
  } finally {
    watch.stop();
    cancel?.removeEventListener('abort', onCancel);
  }
}

/** Stáhne graf a rozbalí ho (v5); nezabalený soubor v1–v4 projde beze změny. */
async function load(url: string, onActivity?: () => void, cancel?: AbortSignal): Promise<ArrayBuffer> {
  const bytes = await unpackRoads(await attempt(url, onActivity, cancel));
  const whole = bytes.byteLength === bytes.buffer.byteLength;
  return (whole ? bytes : bytes.slice()).buffer as ArrayBuffer;
}

export async function fetchRoads(url: string, onActivity?: () => void, cancel?: AbortSignal): Promise<ArrayBuffer> {
  try {
    return await load(url, onActivity, cancel);
  } catch (error) {
    if (cancel?.aborted || (error instanceof RoadHttpError && !error.temporary)) throw error;
    await new Promise(resolve => setTimeout(resolve, RETRY_MS));
    return load(url, onActivity, cancel);
  }
}

/** graf a výšky jeho tunelů: dva soubory s různým zdrojem a licencí */
export interface RoadFiles { buf: ArrayBuffer; levels: RoadLevels | undefined }

/** Oba soubory souběžně; `x-levels.json` leží vedle `x.bin` a bez něj se graf nepoužije. */
export async function fetchRoadFiles(url: string, onActivity?: () => void): Promise<RoadFiles> {
  const [buf, levels] = await Promise.all([fetchRoads(url, onActivity), fetchRoads(url.replace(/\.bin$/, '-levels.json'), onActivity)]);
  return { buf, levels: JSON.parse(new TextDecoder().decode(levels)) as RoadLevels };
}

/** Trvalá HTTP chyba (např. 404) se automaticky neopakuje; síť, timeout a 408/429/5xx ano. */
export function isTemporaryRoadError(error: unknown): boolean {
  return !(error instanceof RoadHttpError) || error.temporary;
}
