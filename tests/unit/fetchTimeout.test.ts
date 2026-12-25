import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchArrayBufferWithTimeout, REGION_FETCH_TIMEOUT_MS } from '../../src/world/fetchTimeout';

const request = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request.mockReset());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** tělo, které posílá kusy každých `intervalMs`; celková doba je `chunks * intervalMs`. */
function chunked(bytes: Uint8Array, chunks: number, intervalMs: number): Response {
  return new Response(new ReadableStream<Uint8Array>({
    start(stream) {
      for (let i = 0; i < chunks; i++) {
        setTimeout(() => {
          const from = Math.floor(i * bytes.length / chunks), to = Math.floor((i + 1) * bytes.length / chunks);
          stream.enqueue(bytes.slice(from, to));
          if (i === chunks - 1) stream.close();
        }, intervalMs * (i + 1));
      }
    },
  }));
}

describe('limit stahování dat okolí podle nečinnosti', () => {
  it('pomalé trvalé stahování 90 s s daty po 10 s uspěje bez přerušení a opakování', async () => {
    const bytes = Uint8Array.from({ length: 90 }, (_, i) => i);
    request.mockImplementation(async () => chunked(bytes, 9, 10_000));
    const activity = vi.fn();
    const pending = fetchArrayBufferWithTimeout('/region/slow', REGION_FETCH_TIMEOUT_MS, 'Vypršel čas', { onActivity: activity });
    let result: Uint8Array | undefined;
    void pending.then(buf => { result = new Uint8Array(buf); });
    await vi.advanceTimersByTimeAsync(90_000);
    await pending;
    expect(result).toEqual(bytes);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(activity.mock.calls.length).toBeGreaterThanOrEqual(10); // hlavička + 9 kusů
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hlavička obnoví lhůtu i pozdějším kusům těla', async () => {
    const bytes = Uint8Array.of(1, 2, 3, 4);
    request.mockImplementationOnce(() => new Promise<Response>(resolve => {
      setTimeout(() => resolve(chunked(bytes, 3, 10_000)), 29_000);
    }));
    const pending = fetchArrayBufferWithTimeout('/region/headers', REGION_FETCH_TIMEOUT_MS, 'Vypršel čas');
    await vi.advanceTimersByTimeAsync(59_000);
    await expect(pending).resolves.toEqual(bytes.buffer);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('zastavené tělo se po 30 s bez dat přeruší', async () => {
    request.mockResolvedValue(new Response(new ReadableStream<Uint8Array>({ start() {} })));
    const pending = fetchArrayBufferWithTimeout('/region/stalled', REGION_FETCH_TIMEOUT_MS, 'Vypršel čas');
    const result = pending.then((): Error | null => null, e => e as Error);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe('Vypršel čas');
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('po přijatém kusu se lhůta počítá znovu od tohoto kusu', async () => {
    request.mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        setTimeout(() => stream.enqueue(Uint8Array.of(7)), 10_000);
      },
    })));
    const pending = fetchArrayBufferWithTimeout('/region/half', REGION_FETCH_TIMEOUT_MS, 'Vypršel čas');
    const result = pending.then((): Error | null => null, e => e as Error);
    await vi.advanceTimersByTimeAsync(10_000); // přijde první kus
    await vi.advanceTimersByTimeAsync(29_999);
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe('Vypršel čas');
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
