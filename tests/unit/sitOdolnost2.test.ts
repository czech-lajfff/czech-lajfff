import { afterEach, describe, expect, it, vi } from 'vitest';
import { SampleBank } from '../../src/audio/sampleBank';
import { UltraDogs } from '../../src/city/ultraDogs';
import { fetchIdleBytes } from '../../src/data/idleFetch';
import { loadGroceries } from '../../src/data/groceries';
import { preloadShopOpenings, shopOpenings } from '../../src/data/shopOpenings';
import { STALL_MS, UltraMode } from '../../src/render/ultraMode';
import { BallSports } from '../../src/sports/ball/BallSports';
import { loadStatues } from '../../src/world/ultra/landmarks/statues';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const never = () => new Promise<Response>(() => {});
const hangingBody = () => new Response(new ReadableStream({ start() {} }));

describe('odolnost sítě 2', () => {
  it('pomalé ale postupující stahování přes fetchIdleBytes se nepřeruší (celkový čas > idleMs)', async () => {
    vi.useFakeTimers();
    let count = 0;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = () => {
          controller.enqueue(new Uint8Array([++count]));
          if (count === 4) controller.close();
          else setTimeout(send, 40);
        };
        setTimeout(send, 40);
      },
    });
    const pending = fetchIdleBytes('http://localhost/slow.bin', {
      idleMs: 60,
      label: 'slow.bin',
      fetchImpl: async () => new Response(stream, { status: 200 }),
    });
    await vi.advanceTimersByTimeAsync(200);
    const res = await pending;
    expect(res.ok).toBe(true);
    expect([...new Uint8Array(res.bytes!)]).toEqual([1, 2, 3, 4]);
  });

  it('groceries: visící hlavička i tělo vyprší a další volání uspěje', async () => {
    vi.useFakeTimers();
    const p1 = loadGroceries(50, never);
    const rej1 = expect(p1).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(100);
    await rej1;

    const p2 = loadGroceries(50, async () => hangingBody());
    const rej2 = expect(p2).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(100);
    await rej2;

    const valid = { version: 2, snapshot: '2026-12-01', hours: ['24/7'], shops: [[1, 0, 0, 0, 0]] };
    const data = await loadGroceries(50, async () => new Response(JSON.stringify(valid), { status: 200 }));
    expect(data.shops).toEqual([[1, 0, 0, 0, 0]]);
  });

  it('shopOpenings: visící stahování se uvolní a po prodlevě načte', async () => {
    vi.useFakeTimers();
    preloadShopOpenings(1000, 50, never);
    await vi.advanceTimersByTimeAsync(100);
    expect(shopOpenings()).toBeNull();

    const valid = { version: 1, snapshot: '2026-12-01', hours: ['24/7'], ids: [42], at: [0], ban: [] };
    preloadShopOpenings(62_000, 50, async () => new Response(JSON.stringify(valid), { status: 200 }));
    await vi.advanceTimersByTimeAsync(10);
    expect(shopOpenings()?.get(42)?.hours).toBe('24/7');
  });

  it('SampleBank: výchozí stahování má lhůtu nečinnosti a uvolní slot pro další pokus', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockImplementationOnce(never)
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const decoded = { length: 1, numberOfChannels: 1 } as AudioBuffer;
    let now = 0;
    const bank = new SampleBank(undefined, async () => decoded, () => now);
    bank.enabled = true;
    expect(bank.get('cityDay')).toBeNull();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(bank.loaded).toEqual([]);

    now = 10_000;
    expect(bank.get('cityDay')).toBeNull();
    await vi.advanceTimersByTimeAsync(50);
    expect(bank.loaded).toEqual(['cityDay']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('pomalé postupující stahování mapy delší než 30 s přes fetchIdleBytes doběhne', async () => {
    vi.useFakeTimers();
    let count = 0;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = () => {
          controller.enqueue(new Uint8Array([++count]));
          if (count === 4) controller.close();
          else setTimeout(send, 10_000);
        };
        setTimeout(send, 10_000);
      },
    });
    const pending = fetchIdleBytes('http://localhost/world/overview.bin', {
      idleMs: 15_000,
      label: 'overview.bin',
      fetchImpl: async () => new Response(stream, { status: 200 }),
    });
    await vi.advanceTimersByTimeAsync(41_000);
    const res = await pending;
    expect(res.ok).toBe(true);
    expect([...new Uint8Array(res.bytes!)]).toEqual([1, 2, 3, 4]);
  });

  it('UltraMode: položka trvající 90 s se nasadí jednou, load() proběhne jen jednou a po 60 s neblokuje další', async () => {
    vi.useFakeTimers();
    let now = 0, loads = 0;
    let finishSlow!: (v: number) => void;
    const mode = new UltraMode(() => now);
    const applied: string[] = [];

    mode.hold();
    mode.register({
      name: 'země',
      load: () => {
        loads++;
        return new Promise<number>((r) => { finishSlow = r; });
      },
      apply: (v) => { applied.push(`země:${v}`); },
    });
    mode.register({
      name: 'fasády',
      load: async () => 10,
      apply: (v) => { applied.push(`fasády:${v}`); },
    });
    mode.set(true);
    mode.release();

    // po 60 s fronta pustí další položku, ale load() pomalé položky zůstane jen jedno
    now += STALL_MS;
    mode.update();
    await vi.advanceTimersByTimeAsync(10);
    expect(applied).toEqual(['fasády:10']);
    expect(loads).toBe(1);

    // pomalá položka doběhne v 90 s a normálně se jednou nasadí
    now += 30_000;
    finishSlow(1);
    await vi.advanceTimersByTimeAsync(10);
    expect(applied).toEqual(['fasády:10', 'země:1']);
    expect(loads).toBe(1);
  });

  it('Ultra stahování (sochy, psi) mají lhůtu nečinnosti přes fetchIdleBytes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', never);
    const p1 = loadStatues('most', 'http://localhost/');
    const r1 = expect(p1).rejects.toThrow(/vypršel časový limit/);
    const p2 = UltraDogs.load();
    const r2 = expect(p2).rejects.toThrow(/vypršel časový limit/);
    await vi.advanceTimersByTimeAsync(16_000);
    await r1;
    await r2;
  });

  it('BallSports: visící loadAfterFrame vyprší a uvolní loading pro další pokus', async () => {
    vi.useFakeTimers();
    const notify = vi.fn();
    const sports = Object.assign(Object.create(BallSports.prototype), {
      match: null,
      loading: false,
      pitches: new Set(),
      g: {
        player: { pos: { x: 0, z: 0 } },
        physics: { loadAfterFrame: () => new Promise(() => {}) },
        hud: { notify },
        canTravel: true,
        sport: { active: false },
      },
    });
    const p = sports.start({}, { sport: 'futnet', perSide: 2 });
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await p).toBe(false);
    expect(sports.loading).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
  });
});
