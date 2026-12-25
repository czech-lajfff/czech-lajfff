import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchRoads } from '../../src/roads/roadTimeout';

const url = '/data/roads.bin';
const fresh = new Uint8Array([1, 2, 3]).buffer;
const request = vi.fn<typeof fetch>();
const signal = (i: number) => request.mock.calls[i][1]!.signal!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', request.mockReset());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Časový limit roads.bin', () => {
  it('po úspěchu nezůstane časovač ani další pokus', async () => {
    request.mockResolvedValue(new Response(fresh));
    await expect(fetchRoads(url)).resolves.toEqual(fresh);
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal(0).aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([404, 408, 429, 503])('HTTP %i: přeruší přenos, opakuje jen dočasné chyby a jen jednou', async status => {
    request.mockImplementation(async () => new Response(null, { status }));
    const done = expect(fetchRoads(url)).rejects.toThrow(`HTTP ${status}`);
    await vi.runAllTimersAsync();
    await done;
    expect(request).toHaveBeenCalledTimes(status === 404 ? 1 : 2);
    request.mock.calls.forEach((_, i) => expect(signal(i).aborted).toBe(true));
  });

  it('po výpadku sítě zopakuje požadavek s prodlevou a vlastním signálem', async () => {
    request.mockRejectedValueOnce(new TypeError('Síť')).mockResolvedValue(new Response(fresh));
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(399);
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(done).resolves.toEqual(fresh);
    expect(signal(0).aborted).toBe(true);
    expect(signal(1).aborted).toBe(false);
  });

  it('ani hlavičky nereagující na abort nezablokují nový pokus; pozdní tělo zruší bez čtení', async () => {
    let release!: (response: Response) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
      .mockResolvedValue(new Response(fresh));
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(4400);
    await vi.runOnlyPendingTimersAsync();
    expect(signal(0).aborted).toBe(true);
    await expect(done).resolves.toEqual(fresh);
    const cancel = vi.fn();
    const late = new Response(new ReadableStream({ cancel }));
    const read = vi.spyOn(late, 'arrayBuffer');
    release(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(cancel).toHaveBeenCalledOnce();
    expect(read).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pomalé, ale průběžné tělo delší než čtyři sekundy se načte celé', async () => {
    const slow = new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        setTimeout(() => stream.enqueue(new Uint8Array([1])), 3900);
        setTimeout(() => { stream.enqueue(new Uint8Array([2])); stream.close(); }, 7800);
      },
    }));
    request.mockResolvedValue(slow);
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(3999);
    expect(signal(0).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(3901);
    await expect(done).resolves.toEqual(new Uint8Array([1, 2]).buffer);
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal(0).aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pomalé trvalé stahování 90 s s daty po 3 s uspěje bez opakování', async () => {
    const slow = new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        for (let i = 0; i < 30; i++) {
          setTimeout(() => {
            stream.enqueue(new Uint8Array([i]));
            if (i === 29) stream.close();
          }, 3000 * (i + 1));
        }
      },
    }));
    request.mockResolvedValue(slow);
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(90_000);
    await expect(done).resolves.toEqual(Uint8Array.from({ length: 30 }, (_, i) => i).buffer);
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal(0).aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lhůta se měří od hlaviček: pozdní hlavičky i první kus těla ji obnoví', async () => {
    request.mockImplementationOnce(() => new Promise<Response>(resolve => {
      setTimeout(() => resolve(new Response(new ReadableStream<Uint8Array>({
        start(stream) {
          setTimeout(() => { stream.enqueue(new Uint8Array([5])); stream.close(); }, 3900);
        },
      }))), 3900);
    }));
    const activity = vi.fn();
    const done = fetchRoads(url, activity);
    await vi.advanceTimersByTimeAsync(7810);
    await expect(done).resolves.toEqual(new Uint8Array([5]).buffer);
    expect(request).toHaveBeenCalledTimes(1);
    expect(signal(0).aborted).toBe(false);
    expect(activity.mock.calls.length).toBeGreaterThanOrEqual(2);
    await vi.runOnlyPendingTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('přijatý kus těla posune lhůtu a až následné zastavení se přeruší a opakuje', async () => {
    request.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({
      start(stream) {
        setTimeout(() => stream.enqueue(new Uint8Array([9])), 3000);
      },
    }))).mockResolvedValue(new Response(fresh));
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(6999);
    expect(signal(0).aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await vi.runOnlyPendingTimersAsync();
    await vi.advanceTimersByTimeAsync(400);
    await expect(done).resolves.toEqual(fresh);
    expect(request).toHaveBeenCalledTimes(2);
    expect(signal(0).aborted).toBe(true);
    expect(signal(1).aborted).toBe(false);
    await vi.runOnlyPendingTimersAsync();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ustrnulé tělo se po čtyřech sekundách přeruší a úspěšně opakuje', async () => {
    request.mockResolvedValueOnce(new Response(new ReadableStream<Uint8Array>({ start() {} })))
      .mockResolvedValue(new Response(fresh));
    const done = fetchRoads(url);
    await vi.advanceTimersByTimeAsync(4400);
    await vi.runOnlyPendingTimersAsync();
    await expect(done).resolves.toEqual(fresh);
    expect(request).toHaveBeenCalledTimes(2);
    expect(signal(0).aborted).toBe(true);
    expect(signal(1).aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('i při obou visících přenosech skončí v rámci dvou lhůt a prodlevy na opakování', async () => {
    request.mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    const done = expect(fetchRoads(url)).rejects.toThrow(/lhůta/);
    await vi.runAllTimersAsync();
    await done;
    expect(Date.now() - started).toBe(8402); // jeden nulový task turn po každé lhůtě
    expect(request).toHaveBeenCalledTimes(2);
    expect(signal(0).aborted && signal(1).aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
