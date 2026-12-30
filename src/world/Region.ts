import type { TerrainData } from '../data/types';
import { reportWorkerAssetFailure } from '../core/workerAssetFailure';
import type { AirportData } from '../data/regionTypes';
import { decodeTerrain, unpackTerrain } from '../data/worldCodec.mjs';
import { regionRect, REGION_TEX } from '../geo/region';
import type { Terrain } from './Terrain';
import type { GroundTex } from './workerProtocol';
import { retryDelay } from './tileRetry';

const DATA_TIMEOUT_MS = 15_000;
const TEXTURE_TIMEOUT_MS = 30_000;

type TextureResult = { t: 'progress' } | { t: 'ok'; tex: GroundTex; ms: number } | { t: 'error'; message: string };
type BodyKind = 'arrayBuffer' | 'json';

async function readBodyWithActivity<T>(
  res: Response, kind: BodyKind, touch: () => void,
  timeout: Promise<never>, cancelled: Promise<never>,
): Promise<T> {
  const native = kind === 'json' ? Response.prototype.json : Response.prototype.arrayBuffer;
  const method = kind === 'json' ? res.json : res.arrayBuffer;
  if (method !== native || !res.body) {
    const result = kind === 'json' ? res.json() : res.arrayBuffer();
    return await Promise.race([result, timeout, cancelled]) as T;
  }
  const reader = res.body.getReader(), chunks: Uint8Array[] = [];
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
  if (kind === 'json') return JSON.parse(new TextDecoder().decode(bytes)) as T;
  return bytes.buffer as T;
}

/**
 * Low-detail okolí Prahy (~40 × 38 km) a data letiště. Načítá se líně: až při letu (výška kamery, letadlo)
 * nebo při cestě na letiště, takže nezatěžuje start hry ani pochozí režim. Výšky dostane hned Terrain
 * (shader i kolize), textura krajinného pokryvu se maluje ve vlastním workeru a nahrává po pruzích.
 */
export class Region {
  state: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  heights: TerrainData | null = null;
  airport: AirportData | null = null;
  readonly rect = regionRect();
  /** posluchači načtení výšek a dat letiště (textura může dorazit později) */
  readonly onReady: (() => void)[] = [];
  readonly stats = { fetchMs: 0, textureMs: 0, bytes: 0 };
  private promise: Promise<void> | null = null;
  textureReady = false;
  private dataFails = 0;
  private dataRetry: ReturnType<typeof setTimeout> | undefined;
  private textureFails = 0;
  private textureRetry: ReturnType<typeof setTimeout> | undefined;
  private textureGen = 0;
  private stopTexture: (() => void) | undefined;
  private dataAbort: AbortController | undefined;
  private textureT0 = 0;
  private dataGen = 0;
  private readonly onOnline = () => this.retryNow();

  /** `texturePx`: strana textury krajinného pokryvu (`GraphicsSettings.farTexturePx`); známá hned, okolí se může načítat ještě před `Game.preload` */
  constructor(private terrain: Terrain, private dataUrl: string, private prepare?: () => Promise<void>, readonly texturePx: number = REGION_TEX) {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', this.onOnline);
    }
  }

  /** Po výpadku další pokus hned; jinak se data i textura opravují podle retryDelay. */
  retryNow(): void {
    if (this.state === 'error') {
      this.clearDataRetry();
      this.dataFails = 0;
      void this.ensure();
    } else if (this.state === 'loading' && !this.heights) {
      // Visící první načtení dat po návratu sítě nahradíme novým pokusem hned.
      this.dataGen++;
      this.dataAbort?.abort();
      this.promise = null;
      this.clearDataRetry();
      this.dataFails = 0;
      void this.ensure();
    } else if (!this.textureReady && (this.state === 'loading' || this.state === 'ready')) {
      this.clearTextureRetry();
      this.textureFails = 0;
      const loaded = this.promise;
      if (loaded) this.startTexture(`${this.dataUrl}region/`, this.textureT0, loaded, this.dataAbort?.signal);
    }
  }

  /** Probíhající i úspěšný pokus se sdílí, po chybě začne opakování samo po retryDelay. */
  ensure(): Promise<void> {
    if (!this.promise) {
      this.clearDataRetry();
      this.state = 'loading';
      const t0 = performance.now();
      this.textureT0 = t0;
      const base = `${this.dataUrl}region/`;
      const abort = new AbortController();
      this.dataAbort = abort;
      const gen = ++this.dataGen;
      this.promise = this.load(base, t0, abort, gen);
      this.startTexture(base, t0, this.promise, abort.signal);
    }
    return this.promise;
  }

  private clearDataRetry(): void {
    if (this.dataRetry === undefined) return;
    clearTimeout(this.dataRetry);
    this.dataRetry = undefined;
  }

  private clearTextureRetry(): void {
    if (this.textureRetry === undefined) return;
    clearTimeout(this.textureRetry);
    this.textureRetry = undefined;
  }

  private scheduleDataRetry(): void {
    if (this.state !== 'error' || this.dataRetry !== undefined) return;
    this.dataRetry = setTimeout(() => {
      this.dataRetry = undefined;
      if (this.state === 'error') void this.ensure();
    }, retryDelay(++this.dataFails));
  }

  private scheduleTextureRetry(): void {
    if (this.textureReady || this.textureRetry !== undefined) return;
    this.textureRetry = setTimeout(() => {
      this.textureRetry = undefined;
      if (this.textureReady || this.state === 'error' || !this.promise) return;
      this.startTexture(`${this.dataUrl}region/`, this.textureT0, this.promise, this.dataAbort?.signal);
    }, retryDelay(++this.textureFails));
  }

  private async load(base: string, t0: number, abort: AbortController, gen: number): Promise<void> {
    // Tělo začne až po přiřazení this.promise v ensure(); i synchronní výjimka z prepare()
    // tak uklidí správný pokus a nenechá ve promise viset již selhaný příslib.
    await Promise.resolve();
    const timeoutError = () => new Error('Vypršel čas na načtení okolí');
    // Lhůta měří dobu bez přijatých dat: hlavička i každý další kus těla ji obnoví.
    const readFile = async <T>(file: string, kind: BodyKind): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let rejectTimeout!: (error: Error) => void;
      const timeout = new Promise<never>((_, reject) => { rejectTimeout = reject; });
      const arm = () => {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          const error = timeoutError();
          abort.abort(error);
          rejectTimeout(error);
        }, DATA_TIMEOUT_MS);
      };
      let stopAbort = () => {};
      const cancelled = new Promise<never>((_, reject) => {
        const onAbort = () => reject(abort.signal.reason ?? new DOMException('Přenos okolí byl přerušen.', 'AbortError'));
        if (abort.signal.aborted) { onAbort(); return; }
        abort.signal.addEventListener('abort', onAbort, { once: true });
        stopAbort = () => abort.signal.removeEventListener('abort', onAbort);
      });
      arm();
      try {
        const responsePromise = fetch(base + file, { signal: abort.signal }).then(res => {
          if (abort.signal.aborted) {
            void res.body?.cancel().catch(() => {});
            throw abort.signal.reason;
          }
          return res;
        });
        const res = await Promise.race([responsePromise, timeout, cancelled]);
        if (!res.ok) {
          void res.body?.cancel().catch(() => {});
          throw new Error(`${file}: HTTP ${res.status}`);
        }
        arm();
        return await readBodyWithActivity<T>(res, kind, arm, timeout, cancelled);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        stopAbort();
      }
    };
    let prepareTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Lhůta se měří zvlášť pro každý soubor od posledních přijatých dat.
      // Pozdní přenos nezmění scénu, ani kdyby ignoroval abort.
      const data = Promise.all([
        readFile<ArrayBuffer>('terrain.bin', 'arrayBuffer'),
        readFile<AirportData>('airport.json', 'json'),
      ]);
      const prepare = this.prepare?.();
      const prepareReady = prepare
        ? Promise.race([
            prepare,
            new Promise<never>((_, reject) => {
              prepareTimer = setTimeout(() => {
                const error = timeoutError();
                abort.abort(error);
                reject(error);
              }, DATA_TIMEOUT_MS);
            }),
          ]).finally(() => clearTimeout(prepareTimer))
        : Promise.resolve();
      const [[buf, airport]] = await Promise.all([data, prepareReady]);
      if (gen !== this.dataGen) return;
      const heights = decodeTerrain(await unpackTerrain(buf));
      if (gen !== this.dataGen) return;
      // okolí mohlo vzniknout proti jinému datu (hladina y = 0) než terén města: srovnat výšky i letiště
      const shift = Math.round((heights.waterLevelAsl - this.terrain.waterLevelAsl) * 100) / 100;
      if (shift) {
        for (let i = 0; i < heights.heights.length; i++) heights.heights[i] += shift;
        if (airport.plane) airport.plane.y0 += shift;
        heights.waterLevelAsl = this.terrain.waterLevelAsl;
      }
      this.terrain.setRegion(heights);
      this.heights = heights;
      this.airport = airport;
      this.stats.bytes = buf.byteLength;
      this.stats.fetchMs = performance.now() - t0;
      this.state = 'ready';
      this.dataFails = 0;
      this.clearDataRetry();
      for (const f of this.onReady) f();
    } catch (e) {
      abort.abort();
      if (gen !== this.dataGen) return;
      this.promise = null;
      this.state = 'error';
      this.clearTextureRetry();
      console.error('okolí Prahy se nenačetlo:', e);
      this.scheduleDataRetry();
    } finally {
      clearTimeout(prepareTimer);
    }
  }

  /** Volitelná textura nebrzdí cestu. Limit platí i pro start workeru, přenos těla a malování; po chybě se zkusí znovu. */
  private startTexture(base: string, t0: number, loaded: Promise<void>, signal?: AbortSignal): void {
    this.clearTextureRetry();
    this.stopTexture?.();
    this.stopTexture = undefined;
    const gen = ++this.textureGen;
    let worker: Worker | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => { if (gen === this.textureGen) stop(); };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      worker?.terminate();
      if (this.stopTexture === stop) this.stopTexture = undefined;
    };
    const fail = (reason: unknown) => {
      if (stopped || gen !== this.textureGen) return;
      reportWorkerAssetFailure('region-texture');
      stop();
      console.error('textura okolí Prahy:', reason);
      this.scheduleTextureRetry();
    };
    const arm = () => {
      if (stopped) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => fail('Vypršel čas na přípravu textury'), TEXTURE_TIMEOUT_MS);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) return;
    this.stopTexture = stop;
    arm();
    try {
      worker = new Worker(new URL('./regionWorker.ts', import.meta.url), { type: 'module' });
      worker.onerror = e => fail(e.message);
      worker.onmessageerror = () => fail('Nečitelná odpověď workeru');
      worker.onmessage = async (e: MessageEvent<TextureResult>) => {
        const m = e.data;
        if (gen !== this.textureGen) { if (m.t === 'ok') m.tex.map.close(); return; }
        if (m.t === 'progress') { arm(); return; }
        if (m.t === 'error') { fail(m.message); return; }
        if (stopped) { m.tex.map.close(); return; }
        stop();
        // I když textura dorazí první, patří jen k datům tohoto pokusu.
        await loaded;
        if (signal?.aborted) { m.tex.map.close(); return; }
        this.terrain.setRegionTexture(m.tex, this.rect);
        this.stats.textureMs = performance.now() - t0;
        this.textureReady = true;
        this.textureFails = 0;
        this.clearTextureRetry();
      };
      const abs = (f: string) => new URL(base + f, location.href).href;
      worker.postMessage({ pngUrl: abs('landcover.png'), linesUrl: abs('lines.bin'), rect: this.rect, px: this.texturePx });
    } catch (e) {
      fail(e);
    }
  }

  /** bod uvnitř okolí (s okrajem) */
  contains(x: number, z: number, margin = 0): boolean {
    const r = this.rect;
    return x >= r.minX + margin && x <= r.maxX - margin && z >= r.minZ + margin && z <= r.maxZ - margin;
  }
}
