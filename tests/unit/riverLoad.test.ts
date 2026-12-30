import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRiver } from '../../src/world/riverLoad';
import { START_IDLE_MS, StartHttpError } from '../../src/core/startResources';
import { retryDelay } from '../../src/world/tileRetry';
import { readRiver } from '../../tools/lib/river-files.mjs';

const url = '/hra/data/otisk/river.json';
const levelsUrl = '/hra/data/otisk/river-levels.json';
const body = readFileSync('public/data/river.json', 'utf8');
const levelsBody = readFileSync('public/data/river-levels.json', 'utf8');
const river = readRiver();
const levels = vi.fn<typeof fetch>();
const request = vi.fn<typeof fetch>();
const signal = (i: number) => request.mock.calls[i][1]!.signal!;
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

/** Tělo, které pošle první bajt a pak se zastaví. */
function stalledBody() {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      setTimeout(() => controller.enqueue(new TextEncoder().encode(body.slice(0, 1))), 0);
    },
  });
  return new Response(stream);
}

/** Tělo, které posílá kusy po `intervalMs`; každý kus obnoví lhůtu nečinnosti. */
function slowBody(chunks: number, intervalMs: number) {
  const bytes = new TextEncoder().encode(body);
  const size = Math.ceil(bytes.length / chunks);
  const stream = new ReadableStream<Uint8Array>({
    start(stream) {
      let at = 0;
      const next = () => {
        const end = Math.min(bytes.length, at + size);
        stream.enqueue(bytes.slice(at, end));
        at = end;
        if (at >= bytes.length) stream.close();
        else setTimeout(next, intervalMs);
      };
      setTimeout(next, intervalMs);
    },
  });
  return new Response(stream);
}

describe('úseky Vltavy při startu', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    request.mockReset();
    levels.mockReset().mockImplementation(async () => new Response(levelsBody));
    vi.stubGlobal('fetch', (...args: Parameters<typeof fetch>) => (args[0] === levelsUrl ? levels : request)(...args));
  });

  afterEach(() => {
    const timers = vi.getTimerCount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    expect(timers).toBe(0);
  });

  it('ponechá cestu s otiskem a vrátí všechny úseky i řezy', async () => {
    request.mockResolvedValue(new Response(body));
    expect(await loadRiver(url, levelsUrl)).toEqual(river);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe(url);
    expect(signal(0).aborted).toBe(false);
  });

  it.each([400, 403, 404, 410, 501])('HTTP %i: rovnou původní záloha', async status => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockResolvedValue(new Response(null, { status }));
    expect(await loadRiver(url, levelsUrl)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it('neopakuje poškozený JSON', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockResolvedValue(new Response('{"cuts":'));
    expect(await loadRiver(url, levelsUrl)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([408, 429, 500, 502, 503, 504])('HTTP %i: po prodlevě uspěje', async status => {
    request.mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(new Response(body));
    const result = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(retryDelay(1) - 1);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual(river);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][0]).toBe(url);
    expect(signal(1).aborted).toBe(false);
  });

  it('po dvou výpadcích sítě napotřetí uspěje', async () => {
    const broken = new Response(new ReadableStream<Uint8Array>({
      start(controller) { controller.error(new TypeError('síť')); },
    }));
    request.mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(broken).mockResolvedValueOnce(new Response(body));
    const result = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(retryDelay(1) + retryDelay(2));
    expect(await result).toEqual(river);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['mrtvá síť', () => request.mockImplementation(() => new Promise<Response>(() => {})), Error],
    ['trvalá 503', () => request.mockImplementation(async () => new Response(null, { status: 503 })), StartHttpError],
  ])('%s: po třech pokusech chyba pro obrazovku „Zkusit znovu“', async (_name, broken, type) => {
    broken();
    const result = loadRiver(url, levelsUrl).then(() => null, (error: unknown) => error);
    await vi.advanceTimersByTimeAsync(3 * (START_IDLE_MS + 1) + retryDelay(1) + retryDelay(2));
    expect(await result).toBeInstanceOf(type);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('pozdní hlavičky ignorující abort nespustí čtení ani nepřebijí druhý pokus', async () => {
    let release!: (res: Response) => void;
    const cancel = vi.fn();
    const late = new Response(new ReadableStream<Uint8Array>({ cancel }));
    const read = vi.spyOn(late.body!, 'getReader');
    const text = vi.spyOn(late, 'text');
    request.mockReturnValueOnce(new Promise(resolve => { release = resolve; }))
      .mockResolvedValueOnce(new Response(body));
    const result = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(START_IDLE_MS - 1);
    expect(signal(0).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signal(0).aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(await result).toEqual(river);
    release(late);
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect(cancel).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
    expect(text).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('pomalé, ale průběžné tělo se načte celé bez opakování', async () => {
    request.mockResolvedValueOnce(slowBody(4, 2000));
    const result = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(7999);
    expect(signal(0).aborted).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual(river);
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal(0).aborted).toBe(false);
  });

  it('zastavené tělo se po lhůtě bez dat zruší a druhý pokus uspěje', async () => {
    request.mockResolvedValueOnce(stalledBody()).mockResolvedValueOnce(new Response(body));
    const result = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(START_IDLE_MS - 1);
    expect(signal(0).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(signal(0).aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(await result).toEqual(river);
    expect(request).toHaveBeenCalledTimes(2);
    expect(signal(1).aborted).toBe(false);
  });

  it('oba soubory stahuje souběžně, výšky nečekají na river.json', async () => {
    let release!: (res: Response) => void;
    request.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const result = loadRiver(url, levelsUrl);
    expect(request).toHaveBeenCalledTimes(1);
    expect(levels).toHaveBeenCalledTimes(1);
    release(new Response(body));
    expect(await result).toEqual(river);
  });

  it('výšky mají vlastní opakování a bez nich platí původní záloha', async () => {
    request.mockImplementation(async () => new Response(body));
    levels.mockResolvedValueOnce(new Response(null, { status: 503 }));
    const retried = loadRiver(url, levelsUrl);
    await vi.advanceTimersByTimeAsync(retryDelay(1));
    expect(await retried).toEqual(river);
    expect(request).toHaveBeenCalledTimes(1);
    expect(levels).toHaveBeenCalledTimes(2);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    levels.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await loadRiver(url, levelsUrl)).toBeNull();
  });

  it('nesouhlasící úseky obou souborů nespojí', async () => {
    const other = JSON.parse(levelsBody);
    other.pools[0].id = 'jiny';
    request.mockResolvedValue(new Response(body));
    levels.mockResolvedValue(new Response(JSON.stringify(other)));
    expect(await loadRiver(url, levelsUrl)).toBeNull();
  });
});
